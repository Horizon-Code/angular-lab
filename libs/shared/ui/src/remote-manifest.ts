/**
 * A host's manifest: which remotes exist, where they are deployed, and the route and menu entry
 * each one gets. Which industries (root shell) or products (industry shell) exist is
 * configuration, not code: adding one is a manifest change, never a change to the host
 * (factory skill "hierarchical micro-frontends", H3 and H5).
 *
 * ```json
 * {
 *   "remotes": {
 *     "finance-shell": { "entry": "http://localhost:4201/remoteEntry.json", "path": "finance", "label": "Finance", "order": 1,
 *                        "summary": "…", "items": ["Banking", "Crypto (soon)"] },
 *     "health-shell":  { "path": "health", "label": "Health", "order": 2, "summary": "…" }
 *   }
 * }
 * ```
 *
 * A remote without `entry` is announced but not deployed: it appears in the menu as "soon" and
 * gets no route.
 */
export interface RemoteMeta {
  readonly name: string;
  /** Where its remoteEntry.json is. Absent: announced, not available yet. */
  readonly entry?: string;
  /** One URL segment this host gives it. */
  readonly path: string;
  readonly label: string;
  readonly order: number;
  readonly summary?: string;
  readonly items: readonly string[];
}

export interface HostManifest {
  /** Valid entries only, sorted by order then label. */
  readonly remotes: readonly RemoteMeta[];
  /**
   * True when the manifest itself could not be read or is malformed: the host must say so (an
   * error is never shown as "nothing here") and keep its routes failing soft.
   */
  readonly unavailable?: boolean;
}

export interface ParsedManifest {
  readonly manifest: HostManifest;
  /** Entries that were skipped, and why. An invalid entry never breaks the host. */
  readonly problems: readonly string[];
}

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

function validEntry(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? raw : null;
  } catch {
    return null;
  }
}

/** Validates a manifest. Invalid entries are skipped with a reason; a malformed file gives an empty manifest. */
export function parseHostManifest(raw: unknown): ParsedManifest {
  const problems: string[] = [];
  const remotes = (raw as { remotes?: unknown } | null)?.remotes;
  if (!remotes || typeof remotes !== 'object' || Array.isArray(remotes)) {
    return { manifest: { remotes: [], unavailable: true }, problems: ['The manifest has no "remotes" object.'] };
  }
  const valid: RemoteMeta[] = [];
  const paths = new Set<string>();
  for (const [name, value] of Object.entries(remotes as Record<string, unknown>)) {
    const meta = (value ?? {}) as Record<string, unknown>;
    const path = text(meta['path']);
    const label = text(meta['label']);
    const entry = validEntry(meta['entry']);
    if (!NAME.test(name)) {
      problems.push(`"${name}": the remote name must be lower-case words joined by hyphens.`);
      continue;
    }
    if (!path || !SEGMENT.test(path)) {
      problems.push(`"${name}": "path" must be one URL segment (lower-case, no "/" and no parameters).`);
      continue;
    }
    if (!label) {
      problems.push(`"${name}": "label" is required.`);
      continue;
    }
    if (entry === null) {
      problems.push(`"${name}": "entry" must be an http(s) URL.`);
      continue;
    }
    if (paths.has(path)) {
      problems.push(`"${name}": the path "${path}" is already used by another remote.`);
      continue;
    }
    paths.add(path);
    const order = typeof meta['order'] === 'number' && Number.isFinite(meta['order']) ? meta['order'] : Number.MAX_SAFE_INTEGER;
    const items = Array.isArray(meta['items']) ? meta['items'].map(text).filter((i): i is string => !!i) : [];
    valid.push({ name, entry, path, label, order, summary: text(meta['summary']), items });
  }
  valid.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  return { manifest: { remotes: valid }, problems };
}

/** Fetches and validates a host's manifest. Never rejects: if it can't be read, the result says `unavailable`. */
export async function fetchHostManifest(url: string | URL): Promise<HostManifest> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      console.error(`Manifest ${url.toString()} answered ${response.status}.`);
      return { remotes: [], unavailable: true };
    }
    const { manifest, problems } = parseHostManifest(await response.json());
    problems.forEach((p) => console.error(`Manifest ${url.toString()}: ${p}`));
    return manifest;
  } catch (error) {
    console.error(`Manifest ${url.toString()} could not be read.`, error);
    return { remotes: [], unavailable: true };
  }
}

/** The plain name → remoteEntry map Native Federation needs. Announced remotes are left out. */
export function federationMap(manifest: HostManifest): Record<string, string> {
  return Object.fromEntries(manifest.remotes.flatMap((r) => (r.entry ? [[r.name, r.entry]] : [])));
}

/** The remotes that can be opened (deployed), in menu order. */
export function availableRemotes(manifest: HostManifest): readonly RemoteMeta[] {
  return manifest.remotes.filter((r) => !!r.entry);
}
