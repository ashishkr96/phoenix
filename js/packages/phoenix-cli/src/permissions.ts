/**
 * Thrown when a resolved permission list does not include the scope required
 * for the attempted HTTP operation. The middleware throws before any HTTP call
 * is made.
 */
export class PermissionDeniedError extends Error {
  readonly scope: string;
  readonly profileName: string | undefined;

  constructor(scope: string, profileName?: string) {
    const where = profileName
      ? `profile "${profileName}" or defaultPermissions`
      : "defaultPermissions";
    super(`Permission denied: ${scope} (not in ${where})`);
    this.name = "PermissionDeniedError";
    this.scope = scope;
    this.profileName = profileName;
  }
}

type OperationEntry = {
  method: string;
  pathPattern: RegExp;
  scope: string;
};

const OPERATION_MAP: OperationEntry[] = [
  // projects
  {
    method: "DELETE",
    pathPattern: /^\/v1\/projects\/[^/]+$/,
    scope: "projects.delete",
  },
  // spans
  {
    method: "DELETE",
    pathPattern: /^\/v1\/spans\/[^/]+$/,
    scope: "spans.delete",
  },
  // traces
  {
    method: "DELETE",
    pathPattern: /^\/v1\/traces\/[^/]+$/,
    scope: "traces.delete",
  },
  // sessions
  {
    method: "DELETE",
    pathPattern: /^\/v1\/sessions\/[^/]+$/,
    scope: "sessions.delete",
  },
  // datasets
  {
    method: "DELETE",
    pathPattern: /^\/v1\/datasets\/[^/]+$/,
    scope: "datasets.delete",
  },
  // experiments
  {
    method: "DELETE",
    pathPattern: /^\/v1\/experiments\/[^/]+$/,
    scope: "experiments.delete",
  },
  // prompts
  {
    method: "DELETE",
    pathPattern: /^\/v1\/prompts\/[^/]+$/,
    scope: "prompts.delete",
  },
  // annotation_configs
  {
    method: "DELETE",
    pathPattern: /^\/v1\/annotation_configs\/[^/]+$/,
    scope: "annotation_configs.delete",
  },
];

/**
 * Resolve a request to its permission scope.
 *
 * Returns the scope string (e.g. `"datasets.delete"`) when the request matches
 * a known mutating surface, or `null` for read-only (GET) requests.
 *
 * When a non-GET request does not match any entry, returns `undefined` —
 * the caller must treat this as fail-closed.
 */
export function resolveOperation(
  method: string,
  urlPath: string
): string | null | undefined {
  const upperMethod = method.toUpperCase();
  if (upperMethod === "GET") {
    return null;
  }
  const entry = OPERATION_MAP.find(
    (e) => e.method === upperMethod && e.pathPattern.test(urlPath)
  );
  if (entry) {
    return entry.scope;
  }
  // Non-GET, not in map — caller treats as fail-closed
  return undefined;
}

/**
 * Create an openapi-fetch middleware that enforces an allowlist of permission
 * scopes before any mutating HTTP request is made.
 *
 * - GET requests are always allowed (read-only).
 * - Mutating requests (non-GET) are matched against `OPERATION_MAP`.
 *   - If matched: scope must be present in `permissions`; throws `PermissionDeniedError` if absent.
 *   - If unmatched: throws `PermissionDeniedError` with scope `"<unmapped>"` — fail-closed.
 */
export function createPermissionMiddleware(
  permissions: readonly string[],
  profileName?: string
) {
  return {
    onRequest({ request }: { request: Request }) {
      const method = request.method;
      const url = new URL(request.url);
      const pathOnly = url.pathname;

      const scope = resolveOperation(method, pathOnly);

      if (scope === null) {
        // GET — always allowed
        return undefined;
      }

      if (scope === undefined) {
        // Unmapped mutating request — fail closed
        throw new PermissionDeniedError("<unmapped>", profileName);
      }

      if (!permissions.includes(scope)) {
        throw new PermissionDeniedError(scope, profileName);
      }

      return undefined;
    },
  };
}
