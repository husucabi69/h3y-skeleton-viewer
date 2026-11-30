// Solomon v1.3 source shader is byte-exact; this adapter only touches runtime attributes/materials.
(function(){
'use strict';
const base=new URL('assets/muscles/p0-v13/',document.baseURI);
let sourcePromise,texturesPromise;
function once(s,a,b){if(s.split(a).length!==2)throw Error('P0 shader contract: '+a);return s.replace(a,b);}
function material(T,source,textures,quality){
 const m=source.createH3yMuscleMaterial(T,{kind:'muscle',textures,detail:quality});
 const compile=m.onBeforeCompile;
 m.onBeforeCompile=function(s){
   compile.call(this,s);
   const decl='varying vec4 vH3yFiber;', add=decl+'\nvarying vec3 vH3yFiberWorld;';
   s.vertexShader=once(s.vertexShader,decl,add);
   s.vertexShader=once(s.vertexShader,'vH3yFiber = fiber;','vH3yFiber = fiber;\nvH3yFiberWorld = normalize(mat3(modelMatrix)*fiber.xyz);');
   s.fragmentShader=once(s.fragmentShader,decl,add);
   s.fragmentShader=once(s.fragmentShader,'fd = normalize(vH3yFiber.xyz + vec3(0.0, 0.0, 1e-7));','fd = normalize(vH3yFiberWorld);');
   s.fragmentShader=once(s.fragmentShader,'float along = dot(vH3yObj, h3yF);','float along = dot(vH3yObj, normalize(vH3yFiber.xyz + vec3(0.0,0.0,1e-7)));');
   m.userData.compiled=true;
 };
 m.customProgramCacheKey=()=> 'h3y-p0-v13-coordinate-adapter';
 m.userData.h3yMuscleShader='solomon-p0-v13';
 return m;
}
function prepareGeometry(T,source,g){
 const p=g.attributes.position,n=g.attributes.normal,f=g.attributes.fiber||g.attributes._fiber;
 if(!f||f.itemSize!==4||f.count!==p.count||!g.attributes.color||g.attributes.color.itemSize!==4)throw Error('P0 FIBER/COLOR contract');
 const out=new Float32Array(p.count*4),d=new T.Vector3(),v=new T.Vector3();
 for(let i=0;i<p.count;i++){
   v.fromBufferAttribute(n,i).normalize();d.set(f.getX(i),f.getY(i),f.getZ(i));d.addScaledVector(v,-d.dot(v));
   if(d.length()<1e-5){d.set(0,0,1).addScaledVector(v,-v.z);if(d.length()<1e-5)d.set(1,0,0).addScaledVector(v,-v.x);}
   d.normalize();out.set([d.x,d.y,d.z,f.getW(i)],i*4);
 }
 g.setAttribute('fiber',new T.BufferAttribute(out,4));
 source.computeH3ySeamFrame(T,g);
 for(const k of ['aH3yFrame','aH3yDir'])if(!g.attributes[k]?.array.every(Number.isFinite)||g.attributes[k].count!==p.count)throw Error('Invalid '+k);
}
window.H3YMuscleLayer.register('solomon-p0-v13',{
 async prepare({THREE:T,gltf,meshes,item,renderer,quality}){
   if(meshes.length!==10)throw Error('Expected 10 P0 meshes');
   const root=gltf.scene.getObjectByName('H3Y_P0_ZUP_ROOT');
   if(!root||Math.abs(root.quaternion.x+Math.SQRT1_2)>1e-6||Math.abs(root.quaternion.w-Math.SQRT1_2)>1e-6)throw Error('P0 coordinate frame mismatch');
   const source=await (sourcePromise ||= import(new URL('solomon-v13.mjs',base).href));
   const textures=await (texturesPromise ||= source.loadTextures(T,renderer,new URL('tex',base).href));
   const keys=['muscleAlbedo','muscleNormal','muscleOrm','tendonAlbedo','tendonNormal','tendonOrm','mtjMask'];
   if(!keys.every(k=>textures[k]?.image?.width===2048&&textures[k].image.height===2048)){texturesPromise=null;throw Error('Missing 2K P0 textures');}
   const mat=material(T,source,textures,quality);
   for(const o of meshes){
     const old=o.geometry; o.geometry=old.clone(); prepareGeometry(T,source,o.geometry); old.dispose();
     o.material=mat;
   }
   return {setQuality(v){mat.userData.h3yUniforms.uDetail.value=v;},setAmount(v){mat.userData.h3yUniforms.uAmount.value=Math.min(1,Math.max(0,v));},update(){},dispose(){},surfaceOnly:true};
 }
});
})();
