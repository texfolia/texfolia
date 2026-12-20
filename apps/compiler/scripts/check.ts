const mode = process.argv[2];

if (mode === "format") {
  const result = Bun.spawnSync(["gofmt", "-l", "."], {
    stdout: "pipe",
    stderr: "inherit",
  });
  if (result.exitCode !== 0) {
    process.exit(result.exitCode);
  }
  const files = result.stdout.toString().trim();
  if (files.length > 0) {
    process.stdout.write(`${files}\n`);
    process.exit(1);
  }
  process.exit(0);
}

if (mode === "lint") {
  const env: Record<string, string | undefined> = {
    ...process.env,
    GOOS: "linux",
    CGO_ENABLED: "0",
  };
  if (!env.GOARCH && process.arch !== "x64" && process.arch !== "arm64") {
    env.GOARCH = "amd64";
  }
  const result = Bun.spawnSync(["go", "vet", "./..."], {
    stdout: "inherit",
    stderr: "inherit",
    env,
  });
  process.exit(result.exitCode);
}

console.error("Usage: bun scripts/check.ts <format|lint>");
process.exit(2);
