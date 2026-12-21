/**
 * Minimal POSIX-compatible in-memory FS for isomorphic-git (supports binary &
 * nested paths) with base64 JSON serialization for R2 storage.
 */
export class MemoryFs {
  private files = new Map<string, Uint8Array>();
  private dirs = new Set<string>(["/"]);

  private norm(p: string): string {
    const parts: string[] = [];
    for (const seg of p.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return "/" + parts.join("/");
  }

  private ensureParent(p: string) {
    const parts = this.norm(p).split("/").filter(Boolean);
    let cur = "";
    for (let i = 0; i < parts.length - 1; i++) {
      cur += "/" + parts[i];
      this.dirs.add(cur);
    }
  }

  private enoent(p: string) {
    const err = new Error(
      `ENOENT: no such file or directory, '${p}'`,
    ) as Error & { code: string };
    err.code = "ENOENT";
    return err;
  }

  private eexist(p: string) {
    const err = new Error(`EEXIST: file already exists, '${p}'`) as Error & {
      code: string;
    };
    err.code = "EEXIST";
    return err;
  }

  serialize(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.files) {
      out[k] = Buffer.from(v).toString("base64");
    }
    return out;
  }

  static deserialize(data: Record<string, string>): MemoryFs {
    const fs = new MemoryFs();
    for (const [k, b64] of Object.entries(data)) {
      const p = fs.norm(k);
      fs.ensureParent(p);
      fs.files.set(p, new Uint8Array(Buffer.from(b64, "base64")));
    }
    return fs;
  }

  listWorktreeFiles(prefix = "/repo"): Map<string, Uint8Array> {
    const base = this.norm(prefix);
    const out = new Map<string, Uint8Array>();
    for (const [k, v] of this.files) {
      if (!k.startsWith(base + "/")) continue;
      const rel = k.slice(base.length + 1);
      if (rel === ".git" || rel.startsWith(".git/")) continue;
      out.set(rel, v);
    }
    return out;
  }

  promises = {
    readFile: async (
      p: string,
      opts?: string | { encoding?: string },
    ): Promise<Uint8Array | string> => {
      const k = this.norm(p);
      const data = this.files.get(k);
      if (!data) throw this.enoent(k);
      const enc = typeof opts === "string" ? opts : opts?.encoding;
      if (enc === "utf8" || enc === "utf-8") {
        return new TextDecoder().decode(data);
      }
      return data.slice();
    },
    writeFile: async (p: string, data: Uint8Array | string): Promise<void> => {
      const k = this.norm(p);
      this.ensureParent(k);
      const bytes =
        typeof data === "string"
          ? new TextEncoder().encode(data)
          : new Uint8Array(data);
      this.files.set(k, bytes);
    },
    unlink: async (p: string): Promise<void> => {
      const k = this.norm(p);
      if (!this.files.delete(k)) throw this.enoent(k);
    },
    readdir: async (p: string): Promise<string[]> => {
      const k = this.norm(p);
      if (!this.dirs.has(k)) throw this.enoent(k);
      const prefix = k === "/" ? "/" : k + "/";
      const children = new Set<string>();
      for (const d of this.dirs) {
        if (d.startsWith(prefix)) {
          const rest = d.slice(prefix.length).split("/")[0];
          if (rest) children.add(rest);
        }
      }
      for (const f of this.files.keys()) {
        if (f.startsWith(prefix)) {
          const rest = f.slice(prefix.length).split("/")[0];
          if (rest) children.add(rest);
        }
      }
      return Array.from(children);
    },
    mkdir: async (p: string): Promise<void> => {
      const k = this.norm(p);
      if (this.dirs.has(k) || this.files.has(k)) throw this.eexist(k);
      this.ensureParent(k);
      this.dirs.add(k);
    },
    rmdir: async (p: string): Promise<void> => {
      const k = this.norm(p);
      if (!this.dirs.has(k)) throw this.enoent(k);
      this.dirs.delete(k);
    },
    stat: async (p: string) => {
      const k = this.norm(p);
      if (this.dirs.has(k)) {
        return {
          type: "dir" as const,
          mode: 0o040755,
          size: 0,
          ino: 0,
          mtimeMs: Date.now(),
          ctimeMs: Date.now(),
          uid: 1,
          gid: 1,
          dev: 1,
          isFile: () => false,
          isDirectory: () => true,
          isSymbolicLink: () => false,
        };
      }
      const data = this.files.get(k);
      if (!data) throw this.enoent(k);
      return {
        type: "file" as const,
        mode: 0o100644,
        size: data.byteLength,
        ino: 0,
        mtimeMs: Date.now(),
        ctimeMs: Date.now(),
        uid: 1,
        gid: 1,
        dev: 1,
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
      };
    },
    lstat: async (p: string) => this.promises.stat(p),
    readlink: async (p: string) => {
      throw this.enoent(p);
    },
    symlink: async () => {},
    chmod: async () => {},
  };
}
