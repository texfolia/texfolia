import { expect, test } from "bun:test";

import { platformPackage, resolveBinary } from "./resolve.js";

test("platformPackage maps all 8 supported targets", () => {
  expect(platformPackage("linux", "x64", false)).toEqual({
    pkg: "@texfolia/cli-linux-x64-gnu",
    bin: "texfolia",
  });
  expect(platformPackage("linux", "x64", true)).toEqual({
    pkg: "@texfolia/cli-linux-x64-musl",
    bin: "texfolia",
  });
  expect(platformPackage("linux", "arm64", false)).toEqual({
    pkg: "@texfolia/cli-linux-arm64-gnu",
    bin: "texfolia",
  });
  expect(platformPackage("linux", "arm64", true)).toEqual({
    pkg: "@texfolia/cli-linux-arm64-musl",
    bin: "texfolia",
  });
  expect(platformPackage("darwin", "x64", false)).toEqual({
    pkg: "@texfolia/cli-darwin-x64",
    bin: "texfolia",
  });
  expect(platformPackage("darwin", "arm64", false)).toEqual({
    pkg: "@texfolia/cli-darwin-arm64",
    bin: "texfolia",
  });
  expect(platformPackage("win32", "x64", false)).toEqual({
    pkg: "@texfolia/cli-win32-x64-msvc",
    bin: "texfolia.exe",
  });
  expect(platformPackage("win32", "arm64", false)).toEqual({
    pkg: "@texfolia/cli-win32-arm64-msvc",
    bin: "texfolia.exe",
  });
  expect(platformPackage("freebsd", "x64", false)).toBeUndefined();
});

test("resolveBinary honors TEXFOLIA_BINARY and resolves platform packages", () => {
  expect(resolveBinary({ env: { TEXFOLIA_BINARY: "/custom/texfolia" } })).toBe(
    "/custom/texfolia",
  );

  expect(
    resolveBinary({
      env: {},
      platform: "darwin",
      arch: "arm64",
      musl: false,
      resolve: (id) => `/node_modules/${id}`,
    }),
  ).toBe("/node_modules/@texfolia/cli-darwin-arm64/texfolia");

  expect(() =>
    resolveBinary({
      env: {},
      platform: "freebsd",
      arch: "x64",
      musl: false,
    }),
  ).toThrow("Unsupported platform");

  expect(() =>
    resolveBinary({
      env: {},
      platform: "linux",
      arch: "x64",
      musl: false,
      resolve: () => {
        throw new Error("MODULE_NOT_FOUND");
      },
    }),
  ).toThrow("@texfolia/cli-linux-x64-gnu");
});
