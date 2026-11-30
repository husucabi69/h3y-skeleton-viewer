import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(fs.readFileSync('docs/qa/p0-v13-source-receipts.json','utf8'));
for(const f of receipt.files){const b=fs.readFileSync(f.path);assert.equal(b.length,f.bytes,f.path);assert.equal(sha(b),f.sha256,f.path);}
function glb(file){const b=fs.readFileSync(file),n=b.readUInt32LE(12);return {j:JSON.parse(b.subarray(20,20+n)),bin:b.subarray(28+n)};}
function bytes(x,i){const a=x.j.accessors[i],v=x.j.bufferViews[a.bufferView],start=(v.byteOffset||0)+(a.byteOffset||0);const n={5126:4,5125:4,5123:2,5121:1}[a.componentType]*{SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];assert(!v.byteStride||v.byteStride===n);return x.bin.subarray(start,start+a.count*n);}
const src=glb('assets/muscles/p0-v13/P0_longus_capitis_both.glb'),head=glb('assets/modules/head_neck.glb');
const refs=src.j.nodes.filter(n=>n.extras?.h3y_part==='bone');
assert.equal(refs.length,8);for(const n of refs){const o=head.j.nodes.find(x=>x.name===n.name);assert(o,n.name);const a=src.j.meshes[n.mesh].primitives[0],b=head.j.meshes[o.mesh].primitives[0];assert.equal(sha(bytes(src,a.attributes.POSITION)),sha(bytes(head,b.attributes.POSITION)),n.name+' positions');assert.equal(sha(bytes(src,a.indices)),sha(bytes(head,b.indices)),n.name+' indices');}
assert.deepEqual(src.j.nodes[src.j.scenes[0].nodes[0]].rotation,head.j.nodes[head.j.scenes[0].nodes[0]].rotation);
assert(head.j.nodes.some(n=>n.name==='mandible'));assert(!src.j.animations?.length&&!src.j.skins?.length);
const muscles=src.j.nodes.filter(n=>['longus_capitis','origin_slip'].includes(n.extras?.h3y_part));assert.equal(muscles.length,10);
for(const n of muscles){const p=src.j.meshes[n.mesh].primitives[0];assert(p.attributes.FIBER!==undefined&&p.attributes.COLOR_0!==undefined&&!p.targets?.length);}
console.log('PASS: 11 byte-exact P0 source files, 8 matched bone references, 10 muscle meshes, original jaw present; no authored deformation clips');
