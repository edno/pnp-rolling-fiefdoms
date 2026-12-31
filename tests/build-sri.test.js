import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import sri from "../scripts/sri.js";

const { addIntegrity, verifyPreloadIntegrity } = sri;
const files = { "app/app.js": "console.log(1);", "app/other.js": "console.log(2);" };
const readFile = async (file) => {
  if (file in files) return files[file];
  throw Object.assign(new Error("missing"), { code: "ENOENT" });
};
const integrity = (file) => `sha384-${createHash("sha384").update(files[file]).digest("base64")}`;

describe("build SRI patching", () => {
  it("gives the modulepreload link and its script the same integrity", async () => {
    const html = await addIntegrity(
      '<link rel="modulepreload" href="app/app.js?v=v1"/><script type="module" src="app/app.js?v=v1"></script>',
      readFile,
    );
    const value = integrity("app/app.js");
    expect(html).toBe(
      `<link rel="modulepreload" href="app/app.js?v=v1" integrity="${value}"/>` +
        `<script type="module" src="app/app.js?v=v1" integrity="${value}"></script>`,
    );
  });

  it("handles links that are not self-closing and any attribute order", async () => {
    const html = await addIntegrity('<link href="app/app.js" rel="modulepreload">', readFile);
    expect(html).toBe(`<link href="app/app.js" rel="modulepreload" integrity="${integrity("app/app.js")}">`);
  });

  it("hashes a modulepreload with no matching script", async () => {
    const html = await addIntegrity('<link rel="modulepreload" href="app/other.js?v=2" />', readFile);
    expect(html).toBe(`<link rel="modulepreload" href="app/other.js?v=2" integrity="${integrity("app/other.js")}"/>`);
  });

  it("matches uppercase tags and attributes", async () => {
    const html = await addIntegrity(
      '<SCRIPT TYPE="module" SRC="app/app.js"></SCRIPT><LINK REL="modulepreload" HREF="app/app.js">',
      readFile,
    );
    const value = integrity("app/app.js");
    expect(html).toBe(
      `<SCRIPT TYPE="module" SRC="app/app.js" integrity="${value}"></SCRIPT>` +
        `<LINK REL="modulepreload" HREF="app/app.js" integrity="${value}">`,
    );
  });

  it("leaves cross-origin preloads alone", async () => {
    const tag = '<link rel="modulepreload" href="https://example.com/a.js">';
    expect(await addIntegrity(tag, readFile)).toBe(tag);
  });

  it("fails when a modulepreload cannot get integrity", async () => {
    await expect(addIntegrity('<link rel="modulepreload" href="app/gone.js">', readFile)).rejects.toThrow(
      "has no integrity",
    );
  });

  it("fails when a modulepreload differs from its script", () => {
    const html =
      '<link rel="modulepreload" href="app/app.js" integrity="sha384-a">' +
      '<script type="module" src="app/app.js" integrity="sha384-b"></script>';
    expect(() => verifyPreloadIntegrity(html)).toThrow("differs");
  });
});
