import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPhoenixClient } from "../src/client";
import { PermissionDeniedError } from "../src/permissions";
import { saveProfiles } from "../src/profiles";

/**
 * These tests verify that `createPhoenixClient` auto-resolves the active
 * profile's permissions when the caller does not pass them explicitly. The
 * auto-resolution reads from `$XDG_CONFIG_HOME/px/profiles.json`, so each test
 * points XDG_CONFIG_HOME at a temp dir it controls.
 */
describe("createPhoenixClient — permission auto-resolution", () => {
  let tmpDir: string;
  let originalXdg: string | undefined;
  let originalProfileEnv: string | undefined;

  beforeEach(() => {
    originalXdg = process.env.XDG_CONFIG_HOME;
    originalProfileEnv = process.env.PHOENIX_PROFILE;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "phoenix-client-test-"));
    process.env.XDG_CONFIG_HOME = tmpDir;
    delete process.env.PHOENIX_PROFILE;
  });

  afterEach(() => {
    if (originalXdg === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = originalXdg;
    }
    if (originalProfileEnv === undefined) {
      delete process.env.PHOENIX_PROFILE;
    } else {
      process.env.PHOENIX_PROFILE = originalProfileEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not attach permission middleware when no profile is configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({}), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createPhoenixClient({
      config: { endpoint: "http://localhost:6006" },
    });

    // DELETE proceeds to fetch when no profile exists — preserves backward
    // compatibility for users who haven't opted into the profile model.
    await client.DELETE("/v1/projects/{project_identifier}", {
      params: { path: { project_identifier: "any" } },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("denies DELETE when active profile lacks the required scope", async () => {
    saveProfiles({
      version: 1,
      activeProfile: "prod",
      defaultPermissions: ["projects.read"],
      profiles: {
        prod: { endpoint: "http://localhost:6006", project: "main" },
      },
    });

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const client = createPhoenixClient({
      config: { endpoint: "http://localhost:6006" },
    });

    await expect(
      client.DELETE("/v1/projects/{project_identifier}", {
        params: { path: { project_identifier: "any" } },
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows DELETE when active profile declares the required scope", async () => {
    saveProfiles({
      version: 1,
      activeProfile: "prod",
      defaultPermissions: [],
      profiles: {
        prod: {
          endpoint: "http://localhost:6006",
          project: "main",
          permissions: ["projects.delete"],
        },
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({}), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createPhoenixClient({
      config: { endpoint: "http://localhost:6006" },
    });

    await client.DELETE("/v1/projects/{project_identifier}", {
      params: { path: { project_identifier: "any" } },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("GET requests pass through regardless of profile permissions", async () => {
    saveProfiles({
      version: 1,
      activeProfile: "prod",
      defaultPermissions: [],
      profiles: {
        prod: { endpoint: "http://localhost:6006", project: "main" },
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createPhoenixClient({
      config: { endpoint: "http://localhost:6006" },
    });

    await client.GET("/v1/projects");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("explicit permissions argument overrides auto-resolution", async () => {
    // Profile grants delete, but explicit override denies it.
    saveProfiles({
      version: 1,
      activeProfile: "prod",
      defaultPermissions: [],
      profiles: {
        prod: {
          endpoint: "http://localhost:6006",
          permissions: ["projects.delete"],
        },
      },
    });

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const client = createPhoenixClient({
      config: { endpoint: "http://localhost:6006" },
      permissions: [],
    });

    await expect(
      client.DELETE("/v1/projects/{project_identifier}", {
        params: { path: { project_identifier: "any" } },
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
