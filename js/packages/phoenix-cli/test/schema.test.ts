import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { ProfilesFileSchema } from "../src/profiles";

const schemaPath = join(
  import.meta.dirname,
  "..",
  "schemas",
  "profile.schema.json"
);

describe("profile.schema.json smoke tests", () => {
  it("schema file exists and is valid JSON", () => {
    const raw = readFileSync(schemaPath, "utf-8");
    const parsed = JSON.parse(raw);
    expect(parsed.$schema).toBe("http://json-schema.org/draft-07/schema#");
    expect(parsed.type).toBe("object");
    expect(parsed.required).toContain("version");
    expect(parsed.required).toContain("activeProfile");
    expect(parsed.required).toContain("profiles");
  });

  it("accepts a minimal valid profiles file", () => {
    const result = ProfilesFileSchema.safeParse({
      version: 1,
      activeProfile: null,
      profiles: {},
    });
    expect(result.success).toBe(true);
  });

  it("accepts profiles.json with $schema field", () => {
    const result = ProfilesFileSchema.safeParse({
      $schema:
        "https://raw.githubusercontent.com/Arize-ai/phoenix/v1.0.0/js/packages/phoenix-cli/schemas/profile.schema.json",
      version: 1,
      activeProfile: "prod",
      profiles: {
        prod: { endpoint: "https://phoenix.example.com", project: "main" },
      },
    });
    expect(result.success).toBe(true);
  });

  it("accepts profiles.json with defaultPermissions", () => {
    const result = ProfilesFileSchema.safeParse({
      version: 1,
      activeProfile: null,
      defaultPermissions: ["spans.read", "projects.read"],
      profiles: {},
    });
    expect(result.success).toBe(true);
  });

  it("accepts profile entry with per-profile permissions override", () => {
    const result = ProfilesFileSchema.safeParse({
      version: 1,
      activeProfile: "local",
      defaultPermissions: ["spans.read"],
      profiles: {
        local: {
          endpoint: "http://localhost:6006",
          permissions: ["projects.delete", "spans.write", "spans.read"],
        },
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects version other than 1", () => {
    const result = ProfilesFileSchema.safeParse({
      version: 2,
      activeProfile: null,
      profiles: {},
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing required fields", () => {
    const result = ProfilesFileSchema.safeParse({
      version: 1,
    });
    expect(result.success).toBe(false);
  });

  it("strips unknown top-level fields (zod v4 default strip mode)", () => {
    const result = ProfilesFileSchema.safeParse({
      version: 1,
      activeProfile: null,
      profiles: {},
      unknownField: "oops",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty("unknownField");
    }
  });
});
