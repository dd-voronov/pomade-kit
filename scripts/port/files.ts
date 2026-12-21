// The files the port and its checks read: this repo's, and the Infinitary checkout's at the pin.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { UPSTREAM_ROOT } from "./render.ts";

export const root = fileURLToPath(new URL("../..", import.meta.url));

export function read(path: string): string | undefined {
  return existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined;
}

/** Every file under a folder of this repo, by its path from that folder. */
export function filesUnder(folder: string): string[] {
  if (!existsSync(join(root, folder))) return [];
  return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== ".DS_Store")
    .map((entry) => relative(join(root, folder), join(entry.parentPath, entry.name)))
    .sort();
}

/** The Infinitary commit the port is taken from. */
export const pin = readFileSync(join(root, UPSTREAM_ROOT, "PIN"), "utf8").trim();

/** The Infinitary checkout: `--repo`, else INFINITARY_REPO, else beside this repo. */
export function checkout(): string {
  const at = process.argv.indexOf("--repo");
  return resolve(root, (at === -1 ? process.env.INFINITARY_REPO : process.argv[at + 1]) ?? "../Infinitary");
}

/** A file of the checkout at the pin, byte for byte; undefined when it is not there. */
export function atPin(repo: string, path: string): Uint8Array | undefined {
  try {
    return execFileSync("git", ["-C", repo, "show", `${pin}:${path}`], { stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}
