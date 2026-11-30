import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifestPath = 'sales-hosting/release-candidate-20261201-usability.json';
const projectId = 'tyhymvgjkoebetyypspj';
const git = (...args) => execFileSync('git', args, {cwd: root, maxBuffer: 4 * 1024 * 1024});
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function readBlob(revision, path) {
  assert.match(revision, /^[a-f0-9]{40}$/, 'A full source commit is required');
  assert.match(path, /^(?:[A-Za-z0-9_-][\w.-]*\/)*[A-Za-z0-9_-][\w.-]*$/, 'A repository file path is required');
  return git('cat-file', 'blob', `${revision}:${path}`);
}

function verifyPinnedFile(revision, file) {
  const bytes = readBlob(revision, file.path);
  assert.equal(bytes.length, file.bytes, `Size mismatch: ${file.path}`);
  assert.equal(digest(bytes), file.sha256, `SHA-256 mismatch: ${file.path}`);
  assert.equal(git('rev-parse', `${revision}:${file.path}`).toString().trim(), file.git_blob_sha,
    `Git blob mismatch: ${file.path}`);
  return bytes.toString('utf8');
}

function verifyRollbackFile(previous, file) {
  const revision = file.source_commit ?? previous.rollback_source_commit;
  const source = file.source_snapshot
    ? JSON.parse(readBlob(revision, file.source_snapshot)).files.find(({name}) => name === file.snapshot_file)?.content
    : readBlob(revision, file.source_path).toString('utf8');
  assert.equal(typeof source, 'string', `Missing rollback source: ${file.deployment_path}`);
  assert.equal(digest(source), file.sha256, `Rollback SHA-256 mismatch: ${file.deployment_path}`);
  return {name: file.deployment_path, content: source};
}

function deployment(name, entrypoint, verifyJwt, files) {
  assert.match(name, /^website-[a-z0-9-]+$/);
  assert.equal(typeof verifyJwt, 'boolean');
  const paths = new Set(files.map(({name}) => name));
  assert.equal(paths.size, files.length, `Duplicate paths: ${name}`);
  assert(paths.has(entrypoint), `Missing relative entrypoint: ${name}`);
  for (const path of paths) {
    assert.match(path, /^(?:[A-Za-z0-9_-][\w.-]*\/)*[A-Za-z0-9_-][\w.-]*$/, `Invalid deploy path: ${path}`);
  }
  return {project_id: projectId, name, entrypoint_path: entrypoint, verify_jwt: verifyJwt, files};
}

const manifestBytes = readFileSync(new URL(`../${manifestPath}`, import.meta.url));
const manifest = JSON.parse(manifestBytes);
assert.equal(manifest.schema, 1);
assert.equal(manifest.project_id, projectId);
assert.equal(manifest.status, 'prepared_only');
assert.match(manifest.source_commit, /^[a-f0-9]{40}$/);
assert.equal(git('rev-parse', `${manifest.source_commit}^{tree}`).toString().trim(), manifest.source_tree);
assert.equal(new Set(manifest.functions.map(({slug}) => slug)).size, manifest.functions.length,
  'Each function must occur once');

const apply = [];
const rollback = [];
for (const candidate of manifest.functions) {
  const {slug, entrypoint, before} = candidate;
  assert.equal(before.slug, slug);
  const forward = candidate.files.map((file) => ({
    name: file.path,
    content: verifyPinnedFile(manifest.source_commit, file),
  }));
  const prior = before.rollback_files.map((file) => verifyRollbackFile(before, file));
  const priorEntrypoints = prior.map(({name}) => name).filter((name) => name === 'index.ts' || name === `${slug}/index.ts`);
  assert.equal(priorEntrypoints.length, 1, `Ambiguous rollback entrypoint: ${slug}`);
  apply.push(deployment(slug, entrypoint, before.verify_jwt, forward));
  rollback.push(deployment(slug, priorEntrypoints[0], before.verify_jwt, prior));
}

const migrations = manifest.migrations.map((file) => {
  const match = file.path.match(/^supabase\/migrations\/(\d{14})_([a-z0-9_]+)\.sql$/);
  assert(match, `Invalid migration path: ${file.path}`);
  return {version: match[1], name: match[2], query: verifyPinnedFile(manifest.source_commit, file)};
});
const versions = migrations.map(({version}) => version);
assert.deepEqual(versions, [...new Set(versions)].sort(), 'Migrations must be unique and in application order');

const summary = {
  manifest_sha256: digest(manifestBytes),
  source_commit: manifest.source_commit,
  functions: apply.length,
  forward_source_files: new Set(apply.flatMap(({files}) => files.map(({name}) => name))).size,
  rollback_files: rollback.reduce((total, {files}) => total + files.length, 0),
  migrations: migrations.length,
};
const [outputPath, ...extraArgs] = process.argv.slice(2);
assert.equal(extraArgs.length, 0, 'Pass at most one new output path');
if (outputPath) {
  const bundle = {project_id: projectId, manifest: manifestPath, summary, migrations, apply, rollback};
  writeFileSync(outputPath, JSON.stringify(bundle, null, 2) + '\n', {flag: 'wx', mode: 0o600});
}
console.log(JSON.stringify(summary));
