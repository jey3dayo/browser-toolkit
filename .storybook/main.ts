import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";
import type { Plugin } from "vite";

const dirname =
  typeof import.meta.dirname === "undefined"
    ? path.dirname(fileURLToPath(import.meta.url))
    : import.meta.dirname;
const srcDir = path.resolve(dirname, "../src");
const iconsDir = path.resolve(dirname, "../icons");
const staticDirs = [{ from: "../images", to: "/images" }];
if (fs.existsSync(iconsDir)) {
  staticDirs.unshift({ from: "../icons", to: "/icons" });
}
const tomlAsText = (): Plugin => ({
  enforce: "pre",
  load(id: string) {
    if (!id.endsWith(".toml")) {
      return null;
    }
    const code = fs.readFileSync(id, "utf8");
    return {
      code: `export default ${JSON.stringify(code)};`,
      map: null,
    };
  },
  name: "toml-as-text",
});
const config: StorybookConfig = {
  addons: [
    "@chromatic-com/storybook",
    "@storybook/addon-vitest",
    "@storybook/addon-a11y",
    "@storybook/addon-docs",
  ],
  features: { docgenServer: false },
  framework: "@storybook/react-vite",
  staticDirs: (_, { configType }) =>
    configType === "PRODUCTION"
      ? [...staticDirs, { from: "../src/styles", to: "/src/styles" }]
      : staticDirs,
  stories: ["../src/**/*.stories.@(js|jsx|mjs|ts|tsx)"],
  typescript: { reactDocgen: false },
  viteFinal(viteConfig) {
    const plugins: Plugin[] = [];
    if (Array.isArray(viteConfig.plugins)) {
      plugins.push(...viteConfig.plugins);
    } else if (viteConfig.plugins) {
      plugins.push(viteConfig.plugins);
    }
    viteConfig.plugins =
      process.env.VITEST === "true" ? plugins : [...plugins, tomlAsText()];

    viteConfig.resolve ??= {};
    const { alias } = viteConfig.resolve;
    if (Array.isArray(alias)) {
      const existing = alias.find((entry) => entry.find === "@");
      if (existing) {
        existing.replacement = srcDir;
      } else {
        alias.push({ find: "@", replacement: srcDir });
      }
    } else {
      viteConfig.resolve.alias = { ...(alias ?? {}), "@": srcDir };
    }

    viteConfig.optimizeDeps ??= {};
    const include = Array.isArray(viteConfig.optimizeDeps.include)
      ? viteConfig.optimizeDeps.include
      : [];
    viteConfig.optimizeDeps.include = Array.from(
      new Set([
        ...include,
        "react",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "date-fns",
        "react-dom",
        "react-dom/client",
        "@base-ui/react/button",
        "@base-ui/react/dialog",
        "@base-ui/react/field",
        "@base-ui/react/form",
        "@base-ui/react/fieldset",
        "@base-ui/react/input",
        "@base-ui/react/radio",
        "@base-ui/react/radio-group",
        "@base-ui/react/tabs",
        "@base-ui/react/toast",
      ])
    );
    return viteConfig;
  },
};
export default config;
