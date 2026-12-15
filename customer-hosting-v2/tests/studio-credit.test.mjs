import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {withStudioCredit} from '../../supabase/functions/_shared/hosting-sales-links.mjs';

test('review copy and published pages carry the same single unobtrusive link',()=>{
 const input=['index.html','live/2027.htm','shop.HTML','site.css'].map(path=>({path,content:'<body>LIVE</body></html>'}));
 const result=withStudioCredit(input);
 assert.deepEqual(withStudioCredit(result),result);
 assert.equal(result[3],input[3]);
 const faq=readFileSync(new URL('../../website-faq.html',import.meta.url),'utf8');
 for(const f of result.slice(0,3)){
  assert.equal(f.content.split('data-sho-credit').length,2);
  const banner=f.content.slice(10,f.content.indexOf('</body>'));
  assert.match(banner,/rel="sponsored noopener noreferrer"/);
  assert.doesNotMatch(banner,/position:fixed|<script|<img/);
  assert.ok(faq.includes(banner.replace(/href="https:[^"]+"/,'href="website-support.html"')));
 }
 assert.throws(()=>withStudioCredit([{path:'broken.html',content:'<body>'}]));
});
