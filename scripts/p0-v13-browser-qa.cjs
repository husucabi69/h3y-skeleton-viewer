'use strict';
const fs=require('node:fs'),cp=require('node:child_process'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const home=process.env.USERPROFILE,log=path.join(home,'h3y-skeleton-p0-v13-qa.log');fs.writeFileSync(log,'');
function report(x){fs.appendFileSync(log,JSON.stringify(x)+'\n');console.log(JSON.stringify(x));}
const sleep=n=>new Promise(r=>setTimeout(r,n));let chrome;
(async()=>{try{
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'h3y-qa-'));
chrome=cp.spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu-sandbox','--enable-unsafe-swiftshader','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let port;for(let i=0;i<100;i++){await sleep(250);const f=path.join(profile,'DevToolsActivePort');if(fs.existsSync(f)){port=fs.readFileSync(f,'utf8').split('\n')[0];break;}}
assert(port);const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json(),ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let seq=0,pending=new Map(),errors=[];
ws.onmessage=e=>{const o=JSON.parse(e.data);if(o.id&&pending.has(o.id)){pending.get(o.id)(o);pending.delete(o.id);}if(o.method==='Runtime.exceptionThrown')errors.push(o.params.exceptionDetails.exception?.description||o.params.exceptionDetails.text);if(o.method==='Log.entryAdded'&&o.params.entry.level==='error')errors.push(o.params.entry.text);};
const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,o=>o.error?j(Error(JSON.stringify(o.error))):r(o.result));ws.send(JSON.stringify({id,method,params}));});
const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const wait=async expr=>{for(let i=0;i<100;i++){await sleep(400);if(await ev(expr))return;const status=await ev("document.querySelector('#status')?.textContent");if(status?.includes('로드 실패')||errors.length)throw Error(JSON.stringify({status,errors,muscleErrors:await ev('window.__h3y?.S?.muscleErrors')}));}throw Error('timeout: '+expr);};
await send('Page.enable');await send('Runtime.enable');await send('Log.enable');




const url=process.argv[2]||'http://127.0.0.1:8901/index.html#m=head_neck';
await send('Page.enable');await send('Runtime.enable');await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1100,height:820,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url});
await wait("window.__h3y?.S?.muscleGroup?.parent===__h3y.holder&&__h3y.S.muscleApis.length===1&&H3YBoneShader.H3Y_TEX_STATE.loaded",120000);
await ev("document.querySelector('#closeAbout').click()");
await wait("(()=>{const m=__h3y.S.muscleGroup.getObjectByName('lc_muscle_R');return m?.material?.userData?.compiled})()",120000);
const check="(()=>{const x=__h3y,g=x.S.muscleGroup,ms=[],refs=[];g.traverse(o=>{if(o.isMesh)(o.userData.h3yLayer==='muscle'?ms:refs).push(o)});const b=x.holder.getObjectByName('h3y_bone_root'),jaw=b.getObjectByName('mandible');const m=ms[0],t=m.material.userData.h3yUniforms;return {muscles:ms.length,reference:refs.length,hidden:refs.every(o=>!o.visible),jaw:!!jaw&&jaw.visible,bones:b.children[0].getObjectByName('H3Y_MODULE_HEAD_NECK').children.length,compiled:ms.every(o=>o.material.userData.compiled),textures:['uMuscleAlbedo','uMuscleNormal','uMuscleOrm','uTendonAlbedo','uTendonNormal','uTendonOrm','uMtjMask'].map(k=>t[k].value.image.width),fiber:ms.every(o=>o.geometry.attributes.fiber.itemSize===4),amount:t.uAmount.value,sliderDisabled:document.querySelector('#p0Amount').disabled,origin:x.S.data.muscles[0].anchors.origin.length,insertion:x.S.data.muscles[0].anchors.insertion.length,errors:x.S.muscleErrors}})()";
const r=await ev(check);assert.equal(r.muscles,10);assert.equal(r.reference,8);assert(r.hidden&&r.jaw&&r.compiled&&r.fiber&&!r.sliderDisabled);assert.equal(r.bones,57);assert.deepEqual(r.textures,[2048,2048,2048,2048,2048,2048,2048]);assert.equal(r.origin,8);assert.equal(r.insertion,2);assert.deepEqual(r.errors,[]);report({integration:r});
const pos="Array.from(__h3y.S.muscleGroup.getObjectByName('lc_muscle_R').geometry.attributes.position.array.slice(0,24))";const rest=await ev(pos);await ev("document.querySelector('#p0Amount').value=0.75;document.querySelector('#p0Amount').dispatchEvent(new Event('input'))");assert.equal((await ev(check)).amount,.75);assert.deepEqual(await ev(pos),rest);report({surfaceAmount:0.75,positionsUnchanged:true});
const fps=()=>ev("new Promise(resolve=>{let first=0,n=0;function f(t){if(!first)first=t;n++;if(t-first>=2200){resolve({fps:(n-1)*1000/(t-first),frames:n-1,ms:t-first});return;}requestAnimationFrame(f);}requestAnimationFrame(f)})");
const metrics=()=>ev("(()=>{const r=__h3y.renderer,g=r.getContext(),e=g.getExtension('WEBGL_debug_renderer_info');return {gpu:e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER),dpr:r.getPixelRatio(),triangles:r.info.render.triangles}})()");
report({pc:await metrics(),raf:await fps()});
let shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(home,'h3y-skeleton-p0-v13-pc.png'),Buffer.from(shot.data,'base64'));
await ev("document.querySelector('#muscleBtn').click()");assert(await ev("__h3y.S.muscleGroup===null&&document.querySelector('#p0Amount').disabled"));
await ev("document.querySelector('#muscleBtn').click()");await wait("!!__h3y.S.muscleGroup?.parent&&__h3y.S.muscleApis.length===1",120000);assert.equal((await ev(check)).muscles,10);report({toggle:'PASS'});
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true});await sleep(1000);const mobile=await metrics(),active=await ev("(__h3y.notifyMotion(),__h3y.renderer.getPixelRatio())");assert(mobile.dpr<=3&&active<=2);await sleep(500);report({mobileEmulation:mobile,activeDpr:active,raf:await fps()});shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(home,'h3y-skeleton-p0-v13-mobile.png'),Buffer.from(shot.data,'base64'));
assert.deepEqual(errors,[]);report({status:'PASS'});ws.close();
}catch(e){report({status:'FAIL',error:String(e),stack:e.stack});process.exitCode=1;}finally{chrome?.kill();setTimeout(()=>process.exit(process.exitCode||0),500);}})();