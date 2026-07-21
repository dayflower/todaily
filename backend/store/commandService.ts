// Slash-command discovery + execution (SPEC#commands).
//
// The user keeps executable scripts (or binaries) in a configured directory; the
// renderer's ⌘K Command palette lists them and runs the one the user picks. This
// service is the main-process half: it scans the directory for executable files,
// parses each one's `@todaily.*` metadata comments (Raycast-style), and runs a
// command with positional `args`, capturing its stdout as JSON. It does NOT
// interpret that JSON — the renderer validates it into actions
// (client/domain/commandActions). Errors (a missing directory, a non-zero exit,
// a timeout, or unparseable JSON) come back as a structured `CommandRunResult`.
//
// Security note: this runs arbitrary executables the user placed in a directory
// they chose, so it is opt-in (no directory configured = the feature is off) and
// single-user/local by design (SPEC#commands). The child inherits the app's
// environment plus a few `TODAILY_*` context vars.

import { spawn } from "node:child_process";
import { open } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import type {
  CommandRunResult,
  SlashCommand,
  SlashCommandArg,
} from "../../client/store/types";
import { readdirIfExists, statIfExists } from "./fsHelpers";

// Kill a command that runs too long (a hung script must not wedge the palette).
const RUN_TIMEOUT_MS = 15_000;
// Bytes of a file head we read to look for `@todaily.*` metadata (and to sniff
// whether the file is binary). Plenty for a comment block; bounded so a large
// binary isn't slurped whole.
const METADATA_HEAD_BYTES = 8192;
// Cap captured stderr in an error message so a chatty failure stays readable.
const STDERR_LIMIT = 2000;

// A discovered command paired with the on-disk path the renderer never sees.
interface CommandEntry {
  command: SlashCommand;
  path: string;
}

// Does this file mode carry any execute bit (owner/group/other)? POSIX only —
// on Windows there is no execute bit, so this would need an extension/shebang
// fallback (documented limitation; macOS/Linux are the target, SPEC#commands).
function isExecutable(mode: number): boolean {
  return (mode & 0o111) !== 0;
}

// Strip a leading line comment marker (`#`, `//`, `--`, `;`, or `rem `) so the
// `@todaily.*` directives work across shell / JS / SQL / ini / batch scripts.
function stripCommentMarker(line: string): string {
  const t = line.trim();
  const m = t.match(/^(#|\/\/|--|;|rem\s+)\s*(.*)$/i);
  return m ? m[2] : t;
}

// Parse the `@todaily.*` metadata out of a file's head text. Returns the title /
// description / args declared, or empty values when none are present.
function parseMetadata(head: string): {
  title: string | null;
  description: string | null;
  args: SlashCommandArg[];
} {
  let title: string | null = null;
  let description: string | null = null;
  const args: SlashCommandArg[] = [];
  const lines = head.split(/\r?\n/).slice(0, 50);
  for (const raw of lines) {
    const line = stripCommentMarker(raw);
    const m = line.match(/^@todaily\.([a-z]+)\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "title" && value) title = value;
    else if (key === "description" && value) description = value;
    else if (key === "arg" && value) {
      // `<name> <type> <placeholder...>` — name required. Only "text" exists
      // for the first cut, so whatever type is declared collapses to it (the
      // slot is parsed so the placeholder keeps its position).
      const parts = value.split(/\s+/);
      const name = parts[0];
      if (!name) continue;
      const placeholder = parts.slice(2).join(" ").trim();
      args.push({ name, type: "text", placeholder: placeholder || null });
    }
  }
  return { title, description, args };
}

// Read a file's head as text for metadata, or `null` when it looks binary (a NUL
// byte in the head) or can't be read. Bounded to METADATA_HEAD_BYTES.
async function readHead(path: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(path, "r");
    const buf = Buffer.alloc(METADATA_HEAD_BYTES);
    const { bytesRead } = await handle.read(buf, 0, METADATA_HEAD_BYTES, 0);
    const head = buf.subarray(0, bytesRead);
    if (head.includes(0)) return null; // binary — no readable metadata
    return head.toString("utf8");
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

// Scan `dir` (recursively) for executable files and build a command entry for
// each. The `id` is the file's path relative to the commands directory with the
// extension dropped and separators normalised to `/` (so `foo/bar.sh` is
// `foo/bar`) — unique per file, and what `runCommand` resolves by. The display
// `name` is the `@todaily.title` when declared, else the `id`; a binary (or a
// script without metadata) also gets no description and free-form (no declared)
// args (SPEC#commands).
async function scan(dir: string | null | undefined): Promise<CommandEntry[]> {
  if (!dir) return [];
  const entries: CommandEntry[] = [];
  // `recursive` returns paths relative to `dir` (with the platform separator);
  // Node doesn't follow symlinked directories, so there's no loop risk.
  for (const rel of await readdirIfExists(dir, { recursive: true })) {
    const path = join(dir, rel);
    const st = await statIfExists(path);
    if (!st?.isFile() || !isExecutable(st.mode)) continue;
    const head = await readHead(path);
    const meta = head ? parseMetadata(head) : null;
    const relNoExt = rel.slice(0, rel.length - extname(rel).length);
    const id = relNoExt.split(sep).join("/");
    entries.push({
      path,
      command: {
        id,
        name: meta?.title || id,
        description: meta?.description ?? null,
        args: meta?.args ?? [],
      },
    });
  }
  return entries;
}

// List the runnable commands in `dir` (executable files, with parsed metadata).
export async function listCommands(
  dir: string | null | undefined,
): Promise<SlashCommand[]> {
  return (await scan(dir)).map((e) => e.command);
}

// Spawn a command and capture its stdout. Resolves a `CommandRunResult`; never
// rejects — a failure is reported via `ok: false` + `error`.
function exec(
  path: string,
  args: string[],
  cwd: string,
  extraEnv: Record<string, string>,
): Promise<CommandRunResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const done = (result: CommandRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(path, args, {
      cwd,
      env: { ...process.env, ...extraEnv },
    });
    // Captured stderr (trimmed/capped), returned regardless of exit code so the
    // renderer can fold it into the run's system-log entry.
    const stderrTail = () => {
      const t = stderr.trim().slice(0, STDERR_LIMIT);
      return t === "" ? null : t;
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done({
        ok: false,
        error: `Command timed out after ${RUN_TIMEOUT_MS / 1000}s.`,
        stderr: stderrTail(),
      });
    }, RUN_TIMEOUT_MS);

    // Decode as UTF-8 so a multibyte character (e.g. a Japanese title) split
    // across chunk boundaries is buffered into a whole string, not corrupted.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (err) => {
      done({
        ok: false,
        error: `Could not run command: ${err.message}`,
        stderr: stderrTail(),
      });
    });
    child.on("close", (code) => {
      if (code !== 0) {
        done({
          ok: false,
          error: `Command exited with code ${code}.`,
          stderr: stderrTail(),
        });
        return;
      }
      const trimmed = stdout.trim();
      if (trimmed === "") {
        // A command that did its work without asking the app to do anything.
        done({ ok: true, output: null, stderr: stderrTail() });
        return;
      }
      try {
        done({
          ok: true,
          output: JSON.parse(trimmed),
          stderr: stderrTail(),
        });
      } catch (err) {
        done({
          ok: false,
          error: `Command output was not valid JSON: ${(err as Error).message}`,
          stderr: stderrTail(),
        });
      }
    });
  });
}

// Run the command with the path-derived `id` from `dir` with positional `args`
// (NOT the display name — two files may declare the same `@todaily.title`). The
// child runs with `cwd` = the commands directory and inherits the environment
// plus `TODAILY_*` context vars (the vault root, the commands dir, today's date).
export async function runCommand(
  dir: string | null | undefined,
  vaultRoot: string | null,
  id: string,
  args: string[],
): Promise<CommandRunResult> {
  if (!dir) {
    return {
      ok: false,
      error: "No commands directory is configured.",
      stderr: null,
    };
  }
  const entry = (await scan(dir)).find((e) => e.command.id === id);
  if (!entry) {
    return {
      ok: false,
      error: `Unknown command "${id}".`,
      stderr: null,
    };
  }
  const now = new Date();
  const date = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
  return exec(entry.path, args, dir, {
    TODAILY_COMMANDS_DIR: dir,
    TODAILY_DATE: date,
    ...(vaultRoot ? { TODAILY_VAULT_ROOT: vaultRoot } : {}),
  });
}
