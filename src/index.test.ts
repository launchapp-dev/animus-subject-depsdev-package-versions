import { describe, expect, it } from "vitest";
import {
  labelsFromVersion,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  packagePath,
  parseVersionId,
  priorityFromVersion,
  statusFromVersion,
  subjectFromVersion,
  toIso,
  versionKey,
  versionSubjectId,
  webUrl,
} from "./index";

const config = {
  apiUrl: "https://api.deps.dev/v3",
  webUrl: "https://deps.dev",
  system: "NPM",
  packageName: "react",
  limit: 100,
};

const version = {
  versionKey: { system: "NPM", name: "react", version: "18.2.0" },
  publishedAt: "2022-06-14T19:46:42Z",
  isDefault: true,
  isDeprecated: false,
  deprecatedReason: "",
  licenses: ["MIT"],
};

describe("deps.dev package version helpers", () => {
  it("builds paths and ids", () => {
    expect(packagePath("npm", "@colors/colors")).toBe("/systems/NPM/packages/%40colors%2Fcolors");
    expect(versionSubjectId("npm", "react", "18.2.0")).toBe("depsdev.package.version:NPM:react:18.2.0");
    expect(parseVersionId("depsdev.package.version:NPM:react:18.2.0")).toEqual({ system: "NPM", packageName: "react", version: "18.2.0" });
  });

  it("maps versions to subjects", () => {
    const subject = subjectFromVersion(config, version);
    expect(subject.id).toBe("depsdev.package.version:NPM:react:18.2.0");
    expect(subject.kind).toBe("depsdev.package.version");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("default");
    expect(subject.custom?.licenses).toEqual(["MIT"]);
  });

  it("maps status bands", () => {
    expect(nativeStatus(version)).toBe("default");
    expect(statusFromVersion(version)).toBe("done");
    expect(priorityFromVersion(version)).toBe(1);
    const deprecated = { ...version, isDefault: false, isDeprecated: true };
    expect(nativeStatus(deprecated)).toBe("deprecated");
    expect(statusFromVersion(deprecated)).toBe("blocked");
  });

  it("extracts labels and URLs", () => {
    expect(versionKey(config, version)).toEqual({ system: "NPM", name: "react", version: "18.2.0" });
    expect(labelsFromVersion(config, version)).toEqual(["NPM", "react", "18.2.0", "default", "license:MIT"]);
    expect(webUrl(config, version)).toBe("https://deps.dev/npm/react/v/18.2.0");
  });

  it("filters by query and list params", () => {
    expect(matchesConfiguredFilters(config, version)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "mit" }, version)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "apache" }, version)).toBe(false);
    expect(matchesFilters(config, version, { status: ["done"] })).toBe(true);
    expect(matchesFilters(config, version, { labels_all: ["NPM", "license:MIT"] })).toBe(true);
  });

  it("normalizes timestamps", () => {
    expect(toIso("2022-06-14T19:46:42Z")).toBe("2022-06-14T19:46:42.000Z");
    expect(toIso(undefined)).toBeUndefined();
  });
});
