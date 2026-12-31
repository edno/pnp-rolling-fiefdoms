const { createHash } = require("node:crypto");

const SCRIPT_TAG = /<script\b[^>]*>/gi;
const LINK_TAG = /<link\b[^>]*>/gi;

function getAttr(tag, name) {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"))?.[1];
}

// Path of a same-origin URL without query/hash, or null for cross-origin ones.
function localPath(url) {
  if (!url || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return null;
  return url.split(/[?#]/)[0].replace(/^(\.?\/)+/, "");
}

const isModuleScript = (tag) => getAttr(tag, "type")?.toLowerCase() === "module";
const isModulePreload = (tag) => getAttr(tag, "rel")?.toLowerCase() === "modulepreload";

// Throws if a same-origin modulepreload link lacks integrity, or differs from
// the integrity of the module script loading the same file.
function verifyPreloadIntegrity(html) {
  const scripts = new Map();
  for (const [tag] of html.matchAll(SCRIPT_TAG)) {
    const file = localPath(getAttr(tag, "src"));
    if (file && isModuleScript(tag)) scripts.set(file, getAttr(tag, "integrity"));
  }
  for (const [tag] of html.matchAll(LINK_TAG)) {
    const file = localPath(getAttr(tag, "href"));
    if (!file || !isModulePreload(tag)) continue;
    const integrity = getAttr(tag, "integrity");
    if (!integrity) {
      throw new Error(`SRI: modulepreload link has no integrity: ${tag}`);
    }
    if (scripts.has(file) && scripts.get(file) !== integrity) {
      throw new Error(`SRI: modulepreload integrity differs from its module script: ${tag}`);
    }
  }
}

// Adds integrity="sha384-..." to same-origin module scripts and modulepreload
// links. `readFile` receives the path relative to the HTML file.
async function addIntegrity(html, readFile) {
  const hashes = new Map();

  async function hashOf(file) {
    try {
      const content = await readFile(file);
      return createHash("sha384").update(content).digest("base64");
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
      console.warn(`⚠ Could not compute SRI hash, script not found: ${file}`);
      return null;
    }
  }

  async function patch(tag, urlAttr, applies) {
    const file = localPath(getAttr(tag, urlAttr));
    if (!file || !applies(tag) || getAttr(tag, "integrity")) return tag;
    if (!hashes.has(file)) hashes.set(file, hashOf(file));
    const hash = await hashes.get(file);
    return hash ? tag.replace(/\s*\/?>$/, (end) => ` integrity="sha384-${hash}"${end.trim()}`) : tag;
  }

  async function patchAll(input, regex, urlAttr, applies) {
    const tags = await Promise.all([...input.matchAll(regex)].map(([tag]) => patch(tag, urlAttr, applies)));
    let i = 0;
    return input.replace(regex, () => tags[i++]);
  }

  const withScripts = await patchAll(html, SCRIPT_TAG, "src", isModuleScript);
  const result = await patchAll(withScripts, LINK_TAG, "href", isModulePreload);
  verifyPreloadIntegrity(result);
  return result;
}

module.exports = { addIntegrity, verifyPreloadIntegrity };
