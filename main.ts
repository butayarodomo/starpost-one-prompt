/**
 * STARPOST: LAST LIGHT — Deterministic make.fun Verification Entrypoint (Node 22+)
 *
 * Uses Node.js built-in modules only, makes no network requests, reads repository
 * files relative to import.meta.url, copies POST.json to /output/POST.json for
 * the competition scorer, and writes a deterministic manifest.json to /output.
 */

import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_DIR = process.env.MAKEFUN_BOT_DIR ?? dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function assertNonEmptyFile(filePath: string, label: string): Buffer {
  const st = statSync(filePath);
  if (!st.isFile() || st.size === 0) {
    throw new Error(`${label} must exist and be non-empty at ${filePath}`);
  }
  return readFileSync(filePath);
}

function main(): void {
  const indexFile = 'index.html';
  const indexPath = join(REPO_DIR, indexFile);
  const postPath = join(REPO_DIR, 'POST.json');
  const stylePath = join(REPO_DIR, 'style.css');
  const scriptPath = join(REPO_DIR, 'game.js');

  const indexBytes = assertNonEmptyFile(indexPath, 'index.html');
  const styleBytes = assertNonEmptyFile(stylePath, 'style.css');
  const scriptBytes = assertNonEmptyFile(scriptPath, 'game.js');
  const postBytes = assertNonEmptyFile(postPath, 'POST.json');

  // Validate POST.json parses as a JSON object with a string url field.
  const postObj = JSON.parse(postBytes.toString('utf8')) as { url?: unknown };
  if (typeof postObj !== 'object' || postObj === null || typeof postObj.url !== 'string') {
    throw new Error('POST.json must be a JSON object containing a string "url" field');
  }

  if (!existsSync(OUTPUT_DIR)) {
    mkdirSync(OUTPUT_DIR, { recursive: true, mode: 0o755 });
  }

  const outPostPath = join(OUTPUT_DIR, 'POST.json');
  copyFileSync(postPath, outPostPath);
  chmodSync(outPostPath, 0o644);

  const manifest = {
    game_title: 'STARPOST: LAST LIGHT',
    source_filename: indexFile,
    source_sha256: sha256Hex(indexBytes),
    assets: [
      { file: 'game.js', bytes: scriptBytes.length, sha256: sha256Hex(scriptBytes) },
      { file: 'index.html', bytes: indexBytes.length, sha256: sha256Hex(indexBytes) },
      { file: 'style.css', bytes: styleBytes.length, sha256: sha256Hex(styleBytes) }
    ],
    post_url_present: postObj.url.length > 0,
    status: 'ok'
  };

  const outManifestPath = join(OUTPUT_DIR, 'manifest.json');
  writeFileSync(outManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o644 });
  chmodSync(outManifestPath, 0o644);

  process.stdout.write('STARPOST: LAST LIGHT verification complete (status=ok).\n');
}

main();
