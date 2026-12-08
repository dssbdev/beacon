#!/usr/bin/env node
// Guard against publishing private information. Run: npm run check:public
//
// It scans every publishable file (tracked, or untracked and not gitignored: what
// `git ls-files -co --exclude-standard` lists, minus files deleted from the working tree) and
// fails, naming file and line, when one contains:
//   - a term from config/private-terms.txt (gitignored, so the terms themselves stay private), or
//   - one of the built-in patterns below: a home-directory path or the shape of a secret key.
//
// config/private-terms.txt holds one term per line:
//   - a plain line is a case-insensitive substring:            acme corp
//   - /pattern/flags is a JavaScript regular expression:       /\bACME\b/   or   /acme[- ]corp/i
//     (no flags = case-sensitive, as in JavaScript)
//   - blank lines and lines starting with # are skipped.
// Without that file only the built-in patterns are checked. BEACON_PRIVATE_TERMS points at
// another file.
//
// ALLOW lists the exceptions: lines of a file that may contain private terms (the copyright line
// of the licence carries the author's name). No dependencies: Node and git only.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TERMS_FILE = process.env.BEACON_PRIVATE_TERMS ? path.resolve(process.env.BEACON_PRIVATE_TERMS) : path.join(ROOT, "config", "private-terms.txt");

/** Lines on which private terms are allowed: path (forward slashes) → pattern of the exempt lines. Built-in patterns still apply. */
const ALLOW = {
  LICENSE: /^Copyright \(c\) /,
};

/** Text that looks like a built-in hit and is not one. It is blanked before the built-in patterns run. */
const BUILTIN_SAFE = [
  /postgresql:\/\/beacon:beacon@localhost(:\d+)?\/[\w-]*/g, // the documented local dev database of docker-compose.yml
  /C:\\\\?path\\\\?to\\\\?beacon/gi, // the README's placeholder path
  /\/Users\/<[^>]*>\//g, // a placeholder such as /Users/<name>/
];

const BUILTIN = [
  { name: "Windows home path", re: /[A-Za-z]:[\\/]{1,2}Users[\\/]/i },
  { name: "macOS home path", re: /\/Users\/[A-Za-z0-9._-]+\// },
  { name: "Linux home path", re: /\/home\/[a-z][a-z0-9._-]*\// },
  { name: "private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "API key (sk-...)", re: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { name: "GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/ },
  { name: "AWS access key id", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: "JSON Web Token", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: "connection string with a password", re: /\b[a-z][a-z0-9+]*:\/\/[^\s:/@"'`<>${}]+:[^\s:/@"'`<>${}]+@[^\s/"'`]+/i },
];

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The terms of the private file as { source, re }. A broken regular expression stops the run. */
function loadTerms() {
  if (!fs.existsSync(TERMS_FILE)) return null;
  const terms = [];
  const lines = fs.readFileSync(TERMS_FILE, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const asRegex = /^\/(.+)\/([a-z]*)$/.exec(line);
    try {
      // The g flag would make test() remember its position between lines.
      terms.push({ source: line, re: asRegex ? new RegExp(asRegex[1], asRegex[2].replace(/g/g, "")) : new RegExp(escapeRegExp(line), "i") });
    } catch (err) {
      console.error(`check-public: ${TERMS_FILE}:${index + 1}: not a valid pattern: ${line} (${err.message})`);
      process.exit(2);
    }
  });
  return terms;
}

function publishableFiles() {
  let out;
  try {
    out = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    // git decides which files are publishable, so there is nothing to check without it.
    console.error(`check-public: cannot list the publishable files. This needs git and a git repository in ${ROOT}.
    ${String(err.stderr || err.message).trim()}`);
    process.exit(2);
  }
  // A file deleted from the working tree and not yet committed is still listed: it will not be published.
  return [...new Set(out.split("\0").filter(Boolean))].filter((file) => fs.existsSync(path.join(ROOT, file))).sort();
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The searchable bytes of a binary file. In a PNG the compressed pixel data (IDAT) is left out: it cannot hold readable text, and random bytes would match short terms by chance. Metadata chunks stay. */
function searchableBytes(bytes) {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return bytes;
  const kept = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > bytes.length) return bytes; // not a well-formed PNG: search all of it
    if (type !== "IDAT") kept.push(bytes.subarray(offset + 4, end - 4), Buffer.from("\n"));
    offset = end;
  }
  return Buffer.concat(kept);
}

const terms = loadTerms();
const files = publishableFiles();
const hits = [];

for (const file of files) {
  const bytes = fs.readFileSync(path.join(ROOT, file));
  const isBinary = bytes.subarray(0, 8000).includes(0);
  // A binary file is searched as one latin1 string (metadata such as an author field is plain bytes).
  const lines = isBinary ? [searchableBytes(bytes).toString("latin1")] : bytes.toString("utf8").split(/\r?\n/);
  const exempt = ALLOW[file];
  const report = (lineNo, what, line) => hits.push({ file, where: isBinary ? "binary" : String(lineNo), what, excerpt: isBinary ? "" : line.trim().slice(0, 160) });

  // The file's own path counts too.
  for (const term of terms ?? []) if (term.re.test(file)) report(0, `private term ${term.source} in the file name`, file);

  lines.forEach((line, index) => {
    if (!exempt?.test(line)) for (const term of terms ?? []) if (term.re.test(line)) report(index + 1, `private term ${term.source}`, line);
    const cleaned = BUILTIN_SAFE.reduce((text, safe) => text.replace(safe, ""), line);
    for (const builtin of BUILTIN) if (builtin.re.test(cleaned)) report(index + 1, builtin.name, line);
  });
}

const termsNote = terms ? `${terms.length} private term(s) from ${path.relative(ROOT, TERMS_FILE)}` : `no ${path.relative(ROOT, TERMS_FILE)}, built-in patterns only`;
if (hits.length > 0) {
  for (const hit of hits) console.error(`${hit.file}:${hit.where}: ${hit.what}${hit.excerpt ? `\n    ${hit.excerpt}` : ""}`);
  console.error(`\ncheck-public: FAILED. ${hits.length} finding(s) in ${new Set(hits.map((hit) => hit.file)).size} of ${files.length} publishable file(s) (${termsNote}).`);
  process.exit(1);
}
console.log(`check-public: OK. ${files.length} publishable file(s) clean (${termsNote}, ${BUILTIN.length} built-in patterns).`);
