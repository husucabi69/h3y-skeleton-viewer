import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(path.join(root, 'assets/index.json'), 'utf8'));
const urls = new Set();
const hashes = manifest.contentHashes || {};
const known = new Map();
const validHash = x => typeof x === 'string' && /^(?:[a-f0-9]{64}|git-[a-f0-9]{40})$/.test(x);
const relative = u => typeof u === 'string' && /^assets\/[a-zA-Z0-9_./-]+\.glb$/.test(u) && !u.split('/').includes('..') && !u.includes('//');
const add = u => { assert(relative(u), 'Invalid GLB path: ' + u); urls.add(u); };
const check = (x, key) => assert(Object.hasOwn(x, key), 'Missing ' + key + ' on ' + (x.slug || x.key || '?'));
assert(Array.isArray(manifest.muscles), 'muscles must be an array');
for (const k of ['bones', 'modules', 'regions', 'masters']) {
  assert(Array.isArray(manifest[k]), 'Missing collection: ' + k);
  const countKey = k === 'masters' ? 'master' : k;
  assert.equal(manifest.meta.counts[countKey], manifest[k].length, 'Count mismatch: ' + k);
  for (const item of manifest[k]) {
    for (const key of [k === 'regions' ? 'key' : 'slug','ko','tris','bytes']) check(item, key);
    assert(typeof item.ko === 'string' && item.ko.length && Number.isInteger(item.tris) && item.tris > 0 && Number.isInteger(item.bytes) && item.bytes > 0);
    assert(item.url || item.urls?.length, 'No URL: ' + (item.slug || item.key));
    if (item.url) { add(item.url); assert(validHash(item.contentHash), 'Missing contentHash: ' + item.url); assert.equal(item.contentHash, hashes[item.url]); }
    for (const u of item.urls || []) add(u);
    for (const kind of ['disc','lig']) for (const u of item.tissue?.[kind] || []) add(u);
    if (item.muscle !== undefined) assert(Array.isArray(item.muscle), 'muscle must be an array of registry slugs');
  }
}
assert.equal(manifest.meta.counts.muscles, manifest.muscles.length);
for (const item of manifest.muscles) {
  for (const k of ['slug','ko','side','url','tris','bytes','anchors','contentHash']) check(item,k);
  assert(typeof item.slug === 'string' && /^[a-z0-9_-]+$/i.test(item.slug) && !known.has(item.slug), 'Duplicate or invalid muscle slug');
  assert(typeof item.ko === 'string' && item.ko.length && ['R','L','C','B'].includes(item.side), 'Invalid name/side: ' + item.slug);
  assert(Number.isInteger(item.tris) && item.tris > 0 && Number.isInteger(item.bytes) && item.bytes > 0);
  assert(item.anchors && typeof item.anchors === 'object' && !Array.isArray(item.anchors), 'anchors object required');
  assert(Array.isArray(item.anchors.origin) && item.anchors.origin.length && Array.isArray(item.anchors.insertion) && item.anchors.insertion.length, 'origin/insertion anchors required');
  assert(/^[a-f0-9]{64}$/.test(item.contentHash), 'Muscle SHA-256 required');
  assert(item.url.startsWith('assets/muscles/'), 'Muscle assets must be additive under assets/muscles');
  add(item.url); known.set(item.slug,item);
  assert(!hashes[item.url] || hashes[item.url] === item.contentHash, 'Conflicting muscle hash');
  hashes[item.url] = item.contentHash;
  if (item.meshNames !== undefined) assert(Array.isArray(item.meshNames) && item.meshNames.length && item.meshNames.every(n => typeof n === 'string' && n.length), 'Invalid meshNames');
}
for (const k of ['bones','modules','regions','masters']) for (const item of manifest[k]) {
  const refs = item.muscle || [];
  assert.equal(new Set(refs).size, refs.length, 'Repeated muscle slug');
  refs.forEach(s => assert(known.has(s), 'Unknown muscle: ' + s));
}
for (const group of ['discs','spine_ligaments','joint_ligaments']) for (const u of Object.values(manifest.tissue[group] || {})) add(u);
for (const u of Object.keys(hashes)) add(u);
for (const u of urls) assert(validHash(hashes[u]), 'Missing content hash: ' + u);

// Validate the checked-out branch through a loopback HTTP server. No production
// Pages URL is substituted for the candidate; every actual manifest URL is checked.
const server = createServer(async (req,res) => {
  try {
    const u = new URL(req.url,'http://localhost');
    const rel = decodeURIComponent(u.pathname.slice(1));
    if (!urls.has(rel)) { res.writeHead(404).end(); return; }
    const f = path.join(root,rel), info = await stat(f);
    if (!info.isFile()) throw Error('not a file');
    res.writeHead(200,{'Content-Length':info.size,'Content-Type':'model/gltf-binary'});
    if (req.method === 'HEAD') res.end(); else createReadStream(f).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const base = process.env.H3Y_VERIFY_BASE_URL || 'http://127.0.0.1:'+server.address().port+'/';
let checked=0;
try {
  const list=[...urls];
  let cursor=0;
  await Promise.all(Array.from({length:8},async()=>{
    while(cursor<list.length){
      const u=list[cursor++], h=hashes[u];
      const f=path.join(root,u);
      // With local checkout, verify actual content rather than trusting a URL token.
      if(!process.env.H3Y_VERIFY_BASE_URL){
        const buf=await readFile(f);
        const digest=h.startsWith('git-')?'git-'+createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex'):createHash('sha256').update(buf).digest('hex');
        assert.equal(digest,h,'Hash mismatch: '+u);
        const m=manifest.muscles.find(x=>x.url===u);
        if(m) assert.equal(buf.length,m.bytes,'Muscle byte count mismatch: '+u);
      }
      const target=new URL(u,base); target.searchParams.set('v',h);
      const response=await fetch(target,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(30000)});
      assert.equal(response.status,200,'HTTP '+response.status+' '+u);
      checked++;
    }
  }));
  console.log('PASS: '+checked+'/'+urls.size+' manifest GLB URLs HTTP 200; schema and references valid; muscles='+known.size+(process.env.H3Y_VERIFY_BASE_URL?' (remote HTTP only; hashes not read locally)':' (content hashes verified)'));
} finally { await new Promise(resolve=>server.close(resolve)); }
