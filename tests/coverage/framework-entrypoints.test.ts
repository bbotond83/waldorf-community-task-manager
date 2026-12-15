import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy, config } from "../../proxy.ts";
import nextConfig from "../../next.config.ts";
it("propagates a fresh CSP nonce to response and request headers", async () => {
  const first = await proxy(new NextRequest("http://localhost/"));
  const second = await proxy(new NextRequest("http://localhost/"));
  const nonce = first.headers.get("x-middleware-request-x-nonce")!;
  expect(nonce).toBeTruthy();
  expect(first.headers.get("content-security-policy")).toContain("nonce-" + nonce);
  expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(
    first.headers.get("content-security-policy"),
  );
  expect(second.headers.get("content-security-policy")).not.toBe(
    first.headers.get("content-security-policy"),
  );
  expect(first.headers.get("content-security-policy")).toContain("object-src 'none'");
  expect(config.matcher[0]!.missing).toContainEqual({
    type: "header",
    key: "purpose",
    value: "prefetch",
  });
});
it("applies security headers to all routes and hides framework branding", async () => {
  expect(nextConfig.poweredByHeader).toBe(false);
  const entries = await nextConfig.headers!();
  expect(entries[0]!.source).toBe("/:path*");
  expect(entries[0]!.headers).toContainEqual({ key: "X-Frame-Options", value: "DENY" });
  expect(entries[0]!.headers).toContainEqual({ key: "X-Content-Type-Options", value: "nosniff" });
});
it("asks search engines to stay away from every page, in Next and in vercel.json alike (NFR2.15)", async () => {
  const robots = { key: "X-Robots-Tag", value: "noindex, nofollow" };
  const entries = await nextConfig.headers!();
  // The one rule covers every path, so a page response carries it.
  expect(entries[0]!.source).toBe("/:path*");
  expect(entries[0]!.headers).toContainEqual(robots);
  const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    regions: string[];
    git: { deploymentEnabled: boolean };
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  expect(vercel.headers[0]!.source).toBe("/(.*)");
  expect(vercel.headers[0]!.headers).toContainEqual(robots);
  expect(vercel.regions).toEqual(["fra1"]);
  expect(vercel.git.deploymentEnabled).toBe(false);
});
it("also marks the pages noindex in the page metadata (security design)", () => {
  // Read as text: importing the layout would load the local fonts.
  expect(readFileSync("app/layout.tsx", "utf8")).toContain(
    "robots: { index: false, follow: false }",
  );
});
