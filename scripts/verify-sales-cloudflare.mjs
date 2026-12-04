import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const log = readFileSync(process.argv[2], 'utf8');
let deployment = null;
try { deployment = JSON.parse(log); } catch { /* Wrangler deployment output is plain text. */ }
const matches = [...log.matchAll(/https:\/\/sho-web-support-preview\.[a-z0-9-]+\.workers\.dev\b/g)];
const origins = [...new Set(matches.map(m => m[0]))];
assert.equal(origins.length, 1, 'Expected exactly one deployed sales preview URL');
const origin = origins[0];
const manifest = JSON.parse(readFileSync('test-results/sales-cloudflare/package.json', 'utf8'));
const checks = [];
async function probeFetch(url, options = {}) {
  const waits = [0, 1000, 3000];
  for (const [attempt, wait] of waits.entries()) {
    if (wait) await delay(wait);
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
    } catch (error) {
      if (attempt === waits.length - 1 || !['TypeError', 'TimeoutError'].includes(error.name)) {
        throw new Error(`${options.method || 'GET'} ${url} could not be verified`, { cause: error });
      }
    }
  }
}
async function get(path, options = {}) {
  const response = await probeFetch(new URL(path, origin), options);
  assert.equal(new URL(response.url).origin, origin, `Unexpected cross-origin redirect: ${path}`);
  return response;
}
async function getExactAsset(file) {
  // Traffic can briefly reach the previous static version just after deployment.
  let response;
  let hash;
  for (const wait of [0, 1000, 3000, 6000, 10000]) {
    if (wait) await delay(wait);
    response = await get('/' + file.path);
    hash = createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex');
    if (response.status === 200 && hash === file.sha256) break;
  }
  assert.equal(response.status, 200, file.path);
  assert.equal(hash, file.sha256, `Content differs: ${file.path}`);
  return response;
}
for (const file of manifest.files) {
  const response = await getExactAsset(file);
  assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  const mime = response.headers.get('content-type') || '';
  assert.match(mime, file.path.endsWith('.html') ? /text\/html/ : file.path.endsWith('.css') ? /text\/css/ : /(?:text|application)\/javascript/);
  checks.push({ path: '/' + file.path, status: 200, exact_content: true, headers: true, mime: true });
}
for (const path of ['/', '/website-order', '/website-login', '/admin/', '/admin/sales-settings']) {
  const response = await get(path);
  assert.equal(response.status, 200, path);
  checks.push({ path, status: 200, routing: true });
}
for (const path of ['/.git/config', '/.env', '/supabase/functions/website-api/index.ts', '/docs/OWNER_SETUP_RELEASE_20261114.md', '/customer-hosting-v2/package.json', '/test-results/sales-cloudflare/package.json', '/_headers', '/not-a-real-sales-page']) {
  const response = await get(path);
  assert.equal(response.status, 404, path);
  checks.push({ path, status: 404 });
}
const head = await get('/website-client.js', { method: 'HEAD' });
assert.equal(head.status, 200);
assert.equal((await head.arrayBuffer()).byteLength, 0);
checks.push({ path: '/website-client.js', method: 'HEAD', status: 200 });

// Only preflight, malformed input and anonymous read requests. Never submit a
// real order, invoke a send operation, or consume password-recovery rate limits.
const apiBase = 'https://tyhymvgjkoebetyypspj.supabase.co';
const apiChecks = [];
for (const [name, body, expectedStatus] of [
  ['website-order-api', { action: '__migration_invalid_input__' }, 400],
  ['website-customer-access', { action: 'admin_list_orders' }, 401],
  ['website-sales-setup', { action: 'admin_get_sales_settings' }, 401],
  ['website-sales-readiness', { action: 'status' }, 401],
  ['website-password-recovery', { email: '' }, 400],
]) {
  const headers = { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type,apikey,x-client-info' };
  const response = await probeFetch(`${apiBase}/functions/v1/${name}`, { method: 'OPTIONS', headers });
  assert([200, 204].includes(response.status), name + ': preflight must succeed');
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  for (const header of ['authorization', 'content-type', 'apikey', 'x-client-info']) assert(response.headers.get('access-control-allow-headers')?.toLowerCase().includes(header), name + ': missing SDK header ' + header);
  const probe = await probeFetch(`${apiBase}/functions/v1/${name}`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(probe.status, expectedStatus, name + ': retain validation/authentication');
  const previous = await probeFetch(`${apiBase}/functions/v1/${name}`, { method: 'OPTIONS', headers: { ...headers, Origin: 'https://sho-web-support.netlify.app' } });
  assert([200, 204].includes(previous.status));
  assert.equal(previous.headers.get('access-control-allow-origin'), 'https://sho-web-support.netlify.app');
  const foreign = await probeFetch(`${apiBase}/functions/v1/${name}`, { method: 'POST', headers: { Origin: 'https://unrelated-sales-site.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(foreign.status, 403);
  apiChecks.push({ function: name, origin_connected: true, preflight_status: response.status, sdk_headers_allowed: true, safe_probe_status: probe.status, foreign_status: foreign.status, previous_origin_preserved: true });
}
// An unsigned empty webhook must be rejected before any order lookup or reply.
const unsignedWebhook = await probeFetch(`${apiBase}/functions/v1/website-line-webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"events":[]}' });
assert.equal(unsignedWebhook.status, 401, 'LINE webhook must retain signature verification');
const proof = {
  checked_at: new Date().toISOString(), verification_commit: process.env.GITHUB_SHA || null,
  deployed_source_commit: deployment?.source_commit || process.env.GITHUB_SHA || null,
  deployed_version: deployment?.version || log.match(/Current Version ID:\s*([a-f0-9-]{36})/)?.[1] || null, origin,
  static_check_count: checks.length, static_checks: checks, production_api_checks: apiChecks, unsigned_line_webhook_status: unsignedWebhook.status,
  production_cutover: false, production_business_apis_modified: false, protected_settings_origin_verified: true, authentication_and_commercial_flow_complete: false,
  existing_netlify_site_modified: false, dns_modified: false, customer_messages_or_orders_created: 0,
};
writeFileSync('test-results/sales-cloudflare/live.json', JSON.stringify(proof, null, 2) + '\n');
console.log(JSON.stringify({ origin, static_checks_passed: checks.length, connected_preflights: apiChecks.length, unsigned_line_webhook_status: unsignedWebhook.status, authentication_required: true, new_frontend_legacy_mutations_enabled: false, auth_redirect_verified_by_this_probe: false, production_cutover: false }));
