import { describe, expect, it } from "vitest";
import { assertSafeSeedTarget } from "../../scripts/demo-data.js";

describe("demo seed guard", () => {
  it("allows a local development database", () => {
    for (const uri of [
      "mongodb://localhost:27017/bill-splitter",
      "mongodb://127.0.0.1/bill-splitter",
      "mongodb://[::1]:27017/bill-splitter",
    ]) {
      expect(() =>
        assertSafeSeedTarget({ NODE_ENV: "development", MONGODB_URI: uri }, false),
      ).not.toThrow();
    }
  });

  it("refuses production, remote and multi-host databases unless forced", () => {
    const unsafe = [
      { NODE_ENV: "production", MONGODB_URI: "mongodb://localhost:27017/bill-splitter" },
      { NODE_ENV: "development", MONGODB_URI: "mongodb+srv://user:pw@cluster0.example.net/app" },
      { NODE_ENV: "development", MONGODB_URI: "mongodb://db1:27017,db2:27017/app" },
    ];
    for (const env of unsafe) {
      expect(() => assertSafeSeedTarget(env, false)).toThrow(/--force/);
      expect(() => assertSafeSeedTarget(env, true)).not.toThrow();
    }
  });
});
