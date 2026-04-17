import { describe, expect, it } from "vitest";

import { ExitCode, getExitCodeForError } from "../src/exitCodes";
import {
  PermissionDeniedError,
  createPermissionMiddleware,
  resolveOperation,
} from "../src/permissions";

// ---------------------------------------------------------------------------
// PermissionDeniedError
// ---------------------------------------------------------------------------

describe("PermissionDeniedError", () => {
  it("sets scope and profileName", () => {
    const err = new PermissionDeniedError("datasets.delete", "prod");
    expect(err.scope).toBe("datasets.delete");
    expect(err.profileName).toBe("prod");
    expect(err.name).toBe("PermissionDeniedError");
    expect(err).toBeInstanceOf(Error);
  });

  it("omits profileName when not provided", () => {
    const err = new PermissionDeniedError("projects.delete");
    expect(err.profileName).toBeUndefined();
    expect(err.message).toMatch(/defaultPermissions/);
  });

  it("includes profile name in message when provided", () => {
    const err = new PermissionDeniedError("spans.delete", "dev");
    expect(err.message).toMatch(/"dev"/);
  });

  it("maps to PERMISSION_DENIED exit code", () => {
    const err = new PermissionDeniedError("datasets.delete");
    expect(getExitCodeForError(err)).toBe(ExitCode.PERMISSION_DENIED);
  });
});

// ---------------------------------------------------------------------------
// resolveOperation
// ---------------------------------------------------------------------------

describe("resolveOperation", () => {
  it("returns null for GET requests", () => {
    expect(resolveOperation("GET", "/v1/projects")).toBeNull();
    expect(resolveOperation("get", "/v1/datasets/abc-123")).toBeNull();
  });

  it("matches DELETE /v1/projects/{id} → projects.delete", () => {
    expect(resolveOperation("DELETE", "/v1/projects/my-project")).toBe(
      "projects.delete"
    );
  });

  it("matches DELETE /v1/spans/{id} → spans.delete", () => {
    expect(resolveOperation("DELETE", "/v1/spans/span-id")).toBe(
      "spans.delete"
    );
  });

  it("matches DELETE /v1/traces/{id} → traces.delete", () => {
    expect(resolveOperation("DELETE", "/v1/traces/trace-id")).toBe(
      "traces.delete"
    );
  });

  it("matches DELETE /v1/sessions/{id} → sessions.delete", () => {
    expect(resolveOperation("DELETE", "/v1/sessions/session-id")).toBe(
      "sessions.delete"
    );
  });

  it("matches DELETE /v1/datasets/{id} → datasets.delete", () => {
    expect(resolveOperation("DELETE", "/v1/datasets/ds-id")).toBe(
      "datasets.delete"
    );
  });

  it("matches DELETE /v1/experiments/{id} → experiments.delete", () => {
    expect(resolveOperation("DELETE", "/v1/experiments/exp-id")).toBe(
      "experiments.delete"
    );
  });

  it("matches DELETE /v1/prompts/{id} → prompts.delete", () => {
    expect(resolveOperation("DELETE", "/v1/prompts/prompt-id")).toBe(
      "prompts.delete"
    );
  });

  it("matches DELETE /v1/annotation_configs/{id} → annotation_configs.delete", () => {
    expect(resolveOperation("DELETE", "/v1/annotation_configs/cfg-id")).toBe(
      "annotation_configs.delete"
    );
  });

  it("returns undefined for unmapped mutating request (fail-closed)", () => {
    expect(resolveOperation("POST", "/v1/projects")).toBeUndefined();
    expect(resolveOperation("PATCH", "/v1/spans/span-id")).toBeUndefined();
    expect(resolveOperation("PUT", "/v1/unknown/resource")).toBeUndefined();
    expect(resolveOperation("DELETE", "/v1/unknown/resource")).toBeUndefined();
  });

  it("does not match collection paths (no id segment)", () => {
    expect(resolveOperation("DELETE", "/v1/projects")).toBeUndefined();
    expect(resolveOperation("DELETE", "/v1/spans")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// createPermissionMiddleware
// ---------------------------------------------------------------------------

function makeRequest(method: string, url: string): Request {
  return new Request(url, { method });
}

describe("createPermissionMiddleware", () => {
  it("allows GET requests regardless of empty permissions", () => {
    const middleware = createPermissionMiddleware([]);
    expect(() =>
      middleware.onRequest({
        request: makeRequest("GET", "http://localhost:6006/v1/projects"),
      })
    ).not.toThrow();
  });

  it("allows a DELETE when the required scope is present", () => {
    const middleware = createPermissionMiddleware(["datasets.delete"]);
    expect(() =>
      middleware.onRequest({
        request: makeRequest(
          "DELETE",
          "http://localhost:6006/v1/datasets/ds-123"
        ),
      })
    ).not.toThrow();
  });

  it("throws PermissionDeniedError when scope is absent", () => {
    const middleware = createPermissionMiddleware([]);
    expect(() =>
      middleware.onRequest({
        request: makeRequest(
          "DELETE",
          "http://localhost:6006/v1/datasets/ds-123"
        ),
      })
    ).toThrow(PermissionDeniedError);
  });

  it("throws with correct scope when denied", () => {
    const middleware = createPermissionMiddleware(["projects.delete"]);
    let caught: PermissionDeniedError | undefined;
    try {
      middleware.onRequest({
        request: makeRequest(
          "DELETE",
          "http://localhost:6006/v1/datasets/ds-123"
        ),
      });
    } catch (err) {
      caught = err as PermissionDeniedError;
    }
    expect(caught).toBeInstanceOf(PermissionDeniedError);
    expect(caught?.scope).toBe("datasets.delete");
  });

  it("includes profileName in thrown error", () => {
    const middleware = createPermissionMiddleware([], "prod");
    let caught: PermissionDeniedError | undefined;
    try {
      middleware.onRequest({
        request: makeRequest(
          "DELETE",
          "http://localhost:6006/v1/projects/my-project"
        ),
      });
    } catch (err) {
      caught = err as PermissionDeniedError;
    }
    expect(caught?.profileName).toBe("prod");
  });

  it("throws PermissionDeniedError with scope '<unmapped>' for unmapped mutating request (fail-closed)", () => {
    const middleware = createPermissionMiddleware(["projects.delete"]);
    let caught: PermissionDeniedError | undefined;
    try {
      middleware.onRequest({
        request: makeRequest("POST", "http://localhost:6006/v1/projects"),
      });
    } catch (err) {
      caught = err as PermissionDeniedError;
    }
    expect(caught).toBeInstanceOf(PermissionDeniedError);
    expect(caught?.scope).toBe("<unmapped>");
  });

  it("deny-by-default: empty permissions blocks all mutating operations", () => {
    const middleware = createPermissionMiddleware([]);
    const mutatingRequests = [
      makeRequest("DELETE", "http://localhost:6006/v1/projects/p"),
      makeRequest("DELETE", "http://localhost:6006/v1/spans/s"),
      makeRequest("DELETE", "http://localhost:6006/v1/traces/t"),
      makeRequest("DELETE", "http://localhost:6006/v1/sessions/s"),
      makeRequest("POST", "http://localhost:6006/v1/sessions/delete"),
      makeRequest("DELETE", "http://localhost:6006/v1/datasets/d"),
      makeRequest("DELETE", "http://localhost:6006/v1/experiments/e"),
      makeRequest("DELETE", "http://localhost:6006/v1/prompts/p"),
      makeRequest("DELETE", "http://localhost:6006/v1/annotation_configs/c"),
    ];
    for (const request of mutatingRequests) {
      expect(() => middleware.onRequest({ request })).toThrow(
        PermissionDeniedError
      );
    }
  });

  it("grants access only to scopes that are present", () => {
    const middleware = createPermissionMiddleware([
      "spans.delete",
      "traces.delete",
    ]);
    // allowed
    expect(() =>
      middleware.onRequest({
        request: makeRequest("DELETE", "http://localhost:6006/v1/spans/s"),
      })
    ).not.toThrow();
    expect(() =>
      middleware.onRequest({
        request: makeRequest("DELETE", "http://localhost:6006/v1/traces/t"),
      })
    ).not.toThrow();
    // denied — not in list
    expect(() =>
      middleware.onRequest({
        request: makeRequest("DELETE", "http://localhost:6006/v1/projects/p"),
      })
    ).toThrow(PermissionDeniedError);
  });
});
