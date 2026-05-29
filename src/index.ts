import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-depsdev-package-versions";
const VERSION = "0.1.0";
const SUBJECT_KIND = "depsdev.package.version";
const DEFAULT_API_URL = "https://api.deps.dev/v3";
const DEFAULT_WEB_URL = "https://deps.dev";

interface Config {
  apiUrl: string;
  webUrl: string;
  system: string;
  packageName: string;
  query?: string;
  limit: number;
}

interface VersionKey {
  system?: string;
  name?: string;
  version?: string;
}

interface DepsDevPackageVersion {
  versionKey?: VersionKey;
  publishedAt?: string;
  isDefault?: boolean;
  isDeprecated?: boolean;
  deprecatedReason?: string;
  licenses?: string[];
  advisories?: unknown[];
  links?: unknown[];
}

interface DepsDevPackageResponse {
  packageKey?: { system?: string; name?: string };
  versions?: DepsDevPackageVersion[];
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  const system = optionalEnv("DEPSDEV_SYSTEM");
  const packageName = optionalEnv("DEPSDEV_PACKAGE");
  if (!system) throw new Error("DEPSDEV_SYSTEM is required");
  if (!packageName) throw new Error("DEPSDEV_PACKAGE is required");
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("DEPSDEV_API_URL"), DEFAULT_API_URL),
    webUrl: normalizeBaseUrl(optionalEnv("DEPSDEV_WEB_URL"), DEFAULT_WEB_URL),
    system: system.toUpperCase(),
    packageName,
    query: optionalEnv("DEPSDEV_QUERY"),
    limit: readPositiveInt(optionalEnv("DEPSDEV_LIMIT"), 100, 1500),
  };
}

function packagePath(system: string, packageName: string): string {
  return `/systems/${encodeURIComponent(system.toUpperCase())}/packages/${encodeURIComponent(packageName)}`;
}

function versionSubjectId(system: string, packageName: string, version: string): string {
  return `${SUBJECT_KIND}:${system.toUpperCase()}:${packageName}:${version}`;
}

function parseVersionId(id: string): { system: string; packageName: string; version: string } {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const [system, packageName, ...versionParts] = raw.split(":");
  const version = versionParts.join(":");
  if (!system || !packageName || !version) throw new Error(`expected id '${SUBJECT_KIND}:<system>:<package>:<version>', got '${id}'`);
  return { system: system.toUpperCase(), packageName, version };
}

function toIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function versionKey(config: Config, version: DepsDevPackageVersion): Required<VersionKey> {
  return {
    system: (version.versionKey?.system ?? config.system).toUpperCase(),
    name: version.versionKey?.name ?? config.packageName,
    version: version.versionKey?.version ?? "unknown",
  };
}

function nativeStatus(version: DepsDevPackageVersion): string {
  if (version.isDeprecated) return "deprecated";
  if (version.isDefault) return "default";
  return "available";
}

function statusFromVersion(version: DepsDevPackageVersion): SubjectStatus {
  if (version.isDeprecated) return "blocked";
  if (version.isDefault) return "done";
  return "ready";
}

function priorityFromVersion(version: DepsDevPackageVersion): number {
  if (version.isDeprecated) return 4;
  if (version.isDefault) return 1;
  return 2;
}

function labelsFromVersion(config: Config, version: DepsDevPackageVersion): string[] {
  const key = versionKey(config, version);
  const labels = new Set<string>([key.system, key.name, key.version, nativeStatus(version)]);
  for (const license of version.licenses ?? []) labels.add(`license:${license}`);
  return [...labels];
}

function webUrl(config: Config, version: DepsDevPackageVersion): string {
  const key = versionKey(config, version);
  return `${config.webUrl}/${key.system.toLowerCase()}/${encodeURIComponent(key.name)}/v/${encodeURIComponent(key.version)}`;
}

function subjectFromVersion(config: Config, version: DepsDevPackageVersion, fetchedAt = new Date().toISOString()): Subject {
  const key = versionKey(config, version);
  const timestamp = toIso(version.publishedAt) ?? fetchedAt;
  return {
    id: versionSubjectId(key.system, key.name, key.version),
    kind: SUBJECT_KIND,
    title: `deps.dev ${key.system} ${key.name}@${key.version}`,
    description: version.isDeprecated && version.deprecatedReason ? version.deprecatedReason : `deps.dev package version metadata for ${key.name}@${key.version}`,
    status: statusFromVersion(version),
    created_at: timestamp,
    updated_at: timestamp,
    labels: labelsFromVersion(config, version),
    assignee: undefined,
    url: webUrl(config, version),
    native_status: nativeStatus(version),
    priority: priorityFromVersion(version),
    custom: {
      system: key.system,
      package: key.name,
      version: key.version,
      published_at: version.publishedAt,
      is_default: version.isDefault,
      is_deprecated: version.isDeprecated,
      deprecated_reason: version.deprecatedReason,
      licenses: version.licenses,
      advisories: version.advisories,
      links: version.links,
      package_api_url: `${config.apiUrl}${packagePath(key.system, key.name)}`,
      web_url: webUrl(config, version),
      raw: version,
    },
  };
}

function matchesConfiguredFilters(config: Config, version: DepsDevPackageVersion): boolean {
  if (!config.query) return true;
  const key = versionKey(config, version);
  const needle = config.query.toLowerCase();
  const haystack = [
    key.system,
    key.name,
    key.version,
    nativeStatus(version),
    version.deprecatedReason,
    ...(version.licenses ?? []),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, version: DepsDevPackageVersion, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, version)) return false;
  const subject = subjectFromVersion(config, version);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class DepsDevPackageVersionsClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string): Promise<T> {
    const response = await fetch(`${this.config.apiUrl}${path}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`deps.dev API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<DepsDevPackageVersion[]> {
    const response = await this.requestJson<DepsDevPackageResponse>(packagePath(this.config.system, this.config.packageName));
    return (response.versions ?? []).slice(0, this.config.limit);
  }

  async get(system: string, packageName: string, requestedVersion: string): Promise<DepsDevPackageVersion> {
    const response = await this.requestJson<DepsDevPackageResponse>(packagePath(system, packageName));
    const found = (response.versions ?? []).find((version) => (version.versionKey?.version ?? "") === requestedVersion);
    if (!found) throw new Error(`deps.dev package version not found: ${system}:${packageName}:${requestedVersion}`);
    return found;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: DepsDevPackageVersionsClient; config: Config } | null = null;
  const runtime = (): { client: DepsDevPackageVersionsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new DepsDevPackageVersionsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const versions = await client.list();
      return {
        subjects: versions.filter((version) => matchesFilters(config, version, params)).map((version) => subjectFromVersion(config, version)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      const id = parseVersionId(params.id);
      return subjectFromVersion(config, await client.get(id.system, id.packageName, id.version));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["available", "default", "deprecated"],
        status_dispatch_hints: [
          { native_status: "available", status: "ready" },
          { native_status: "default", status: "done" },
          { native_status: "deprecated", status: "blocked" },
        ],
        custom_fields: ["system", "package", "version", "published_at", "is_default", "is_deprecated", "deprecated_reason", "licenses", "advisories", "links", "package_api_url", "web_url", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export { DepsDevPackageVersionsClient, labelsFromVersion, matchesConfiguredFilters, matchesFilters, nativeStatus, packagePath, parseVersionId, priorityFromVersion, statusFromVersion, subjectFromVersion, toIso, versionKey, versionSubjectId, webUrl };

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "deps.dev package versions subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "DEPSDEV_SYSTEM", description: "deps.dev package system, for example NPM, PYPI, CARGO, MAVEN, GO, NUGET, or RUBYGEMS.", required: true },
    { name: "DEPSDEV_PACKAGE", description: "Package name to query in deps.dev, for example react.", required: true },
    { name: "DEPSDEV_API_URL", description: `Optional deps.dev API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "DEPSDEV_WEB_URL", description: `Optional deps.dev web base URL. Defaults to ${DEFAULT_WEB_URL}.`, required: false },
    { name: "DEPSDEV_QUERY", description: "Optional local text query applied to list calls.", required: false },
    { name: "DEPSDEV_LIMIT", description: "Optional list page size from 1 to 1500. Defaults to 100.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
