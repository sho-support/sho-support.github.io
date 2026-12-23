import assert from 'node:assert/strict';
for (const site of ['s879564327','s879564328']) {
  const r = await fetch('https://'+site+'.sho-websites.com/', {redirect:'error',signal:AbortSignal.timeout(20000)});
  await r.body?.cancel();
  console.log(site, 'unpublished HTTPS', r.status);
  assert.equal(r.status,404);
}
