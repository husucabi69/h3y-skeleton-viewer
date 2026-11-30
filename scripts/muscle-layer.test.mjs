import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../h3y-muscle-shader.js',import.meta.url),'utf8');
function makeContext(){
  const window={}; vm.runInNewContext(source,{window,Map,Error,Array});
  return window.H3YMuscleShader;
}
function mesh(name,materialName,userData={}){
  const material={name:materialName,roughness:0.3,metalness:0.5,userData:{},clone(){return {...this,userData:{...this.userData}};}};
  return {isMesh:true,name,userData,material,geometry:{attributes:{position:{},_fiber:{array:[1,2,3,0.5]},_attachment_weight:{array:[0,1]},skinWeight:{array:[1,0,0,0]}}},visible:true};
}
function gltf(meshes){return {scene:{traverse(fn){meshes.forEach(fn);}},animations:[]};}
test('mixed asset: only muscle and tendon selected, embedded bones and teeth hidden',async()=>{
  const bridge=makeContext();
  const m=mesh('longus_capitis_R','h3y_muscle'),t=mesh('lc_origin_slip_C3_R','h3y_tendon'),b=mesh('atlas_C1','h3y_bone',{h3y_bone:'atlas_C1'}),teeth=mesh('tooth_L1_R','h3y_enamel');
  const before=JSON.stringify(m.geometry.attributes);
  const old=m.material;
  const api=await bridge.prepare({},gltf([m,t,b,teeth]),{slug:'p0-test'},null,1);
  assert.equal(m.userData.h3yLayer,'muscle');assert.equal(t.userData.h3yMuscleKind,'tendon');
  assert.equal(b.visible,false);assert.equal(teeth.visible,false);assert.equal(b.material.name,'h3y_bone');
  assert.equal(JSON.stringify(m.geometry.attributes),before);assert.notEqual(m.material,old);assert.equal(old.roughness,0.3);
  assert.equal(typeof api.update,'function');
});
test('registered provider receives selected meshes, untouched attributes and exact dt',async()=>{
  const bridge=makeContext(),m=mesh('longus_capitis_L','muscle'),b=mesh('mandible','h3y_bone');
  let elapsed=0, disposed=0;
  bridge.register('p0-v13-test',{prepare(args){
    assert.equal(args.meshes.length,1); assert.equal(args.meshes[0],m);
    assert.deepEqual(m.geometry.attributes._attachment_weight.array,[0,1]);
    return {update(dt){elapsed+=dt;},dispose(){disposed++;}};
  }});
  const api=await bridge.prepare({},gltf([m,b]),{slug:'p0',shader:'p0-v13-test'},null,1);
  api.update(0.016);api.dispose();assert.equal(elapsed,0.016);assert.equal(disposed,1);
});
test('unknown provider, absent muscles and missing declared mesh fail closed',async()=>{
  const bridge=makeContext(),m=mesh('longus_capitis_L','muscle'),b=mesh('mandible','h3y_bone');
  await assert.rejects(bridge.prepare({},gltf([m]),{slug:'p0',shader:'missing'},null,1),/unavailable/);
  await assert.rejects(bridge.prepare({},gltf([b]),{slug:'p0'},null,1),/No recognized/);
  await assert.rejects(bridge.prepare({},gltf([m]),{slug:'p0',meshNames:['longus_capitis_L','lc_origin_slip_C3_L']},null,1),/Missing declared/);
});
test('viewer routes bones, tissue and muscles separately and advances authored mixer',async()=>{
  const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
  const bone=await readFile(new URL('../h3y-bone-shader.js',import.meta.url),'utf8');
  assert.match(app,/meshFilter: function \(o\) \{ return o.userData.h3yLayer === 'bone'; \}/);
  assert.match(app,/applyH3YTissueShader\(THREE, S.tissueGroup/);
  assert.match(app,/H3YMuscleShader\.prepare\(THREE, gltf, item/);
  assert.match(app,/loader\.loadAsync\(assetUrl\(item.url, item.contentHash\)\)/);
  assert.match(app,/if \(S.mixer\) S.mixer.update\(dt\)/);
  assert.match(app,/idle \? 3.0 : 2.0/);
  assert.match(bone,/options\.meshFilter && !options\.meshFilter\(o\)/);
});
