import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
type Lock = {
  packages: Record<
    string,
    { version?: string; resolved?: string; integrity?: string; dev?: boolean }
  >;
};

const manifest = JSON.parse(readFileSync("package.json", "utf8")) as Manifest;
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as Lock;
const declared = { ...manifest.dependencies, ...manifest.devDependencies };

// These five used to float on "latest", so a new release could change check results without a code change.
const PINNED = ["react", "react-dom", "zod", "@axe-core/playwright", "@playwright/test"] as const;

describe("pinned dependency versions (FR6.2)", () => {
  it.each(PINNED)("pins %s to one exact version, not latest or a range", (name) => {
    const wanted = declared[name];
    expect(wanted, `${name} is declared`).toBeDefined();
    expect(wanted).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each(PINNED)("keeps %s in package.json equal to the version in package-lock.json", (name) => {
    expect(lock.packages[`node_modules/${name}`]?.version).toBe(declared[name]);
  });

  // The Excel reader comes from its maker's own server, not the public registry (U15 NFR7.1).
  it("pins the Excel reader to its maker's exact download address, for development only", () => {
    const address = "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz";
    expect(manifest.devDependencies?.xlsx).toBe(address);
    expect(manifest.dependencies?.xlsx).toBeUndefined();
    const locked = lock.packages["node_modules/xlsx"];
    expect(locked).toMatchObject({ version: "0.20.3", resolved: address, dev: true });
    expect(locked?.integrity).toMatch(/^sha512-/);
  });

  it("pins the CSS check packages to exact versions too", () => {
    for (const name of ["stylelint", "stylelint-config-standard"]) {
      expect(declared[name], name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it("pins the Vercel command line tool of the release workflow to one exact version", () => {
    const workflow = readFileSync(".github/workflows/hosted-release.yml", "utf8");
    const used = [...workflow.matchAll(/vercel@(\S+)/g)].map((match) => match[1]);
    expect(used).toEqual(["48.12.0"]);
  });
});
