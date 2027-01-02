import fs from "node:fs";
import type { Plugin } from "vite";

export const tomlAsText = (): Plugin => ({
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
