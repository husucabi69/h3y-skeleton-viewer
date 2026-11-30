/* H3Y muscle rendering bridge. P0 supplier source is not bundled here. */
(function () {
  'use strict';
  var providers = new Map();
  function register(name, provider) {
    if (!name || !provider || typeof provider.prepare !== 'function') throw Error('Invalid muscle shader provider');
    providers.set(name, provider);
  }
  function classify(o, item) {
    var data = o.userData || {}, name = o.name || '';
    var mats = (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean);
    var names = mats.map(function (m) { return m.name || ''; }).join(' ');
    if (data.h3y_bone || /^h3y_bone_|^tooth_/i.test(name) || /\bh3y_(bone|enamel|cartilage)\b/i.test(names)) return null;
    if (Array.isArray(item.meshNames)) return item.meshNames.includes(name) ? (/tendon|slip/i.test(name) ? 'tendon' : 'muscle') : null;
    if (/tendon|origin_slip|insertion_slip/i.test(name + ' ' + names)) return 'tendon';
    if (/muscle|longus_capitis/i.test(name + ' ' + names)) return 'muscle';
    return null;
  }
  async function prepare(THREE, gltf, item, renderer, quality) {
    var selected = [];
    gltf.scene.traverse(function (o) {
      if (!o.isMesh) return;
      var kind = classify(o, item);
      if (!kind) { o.visible = false; o.userData.h3yLayer = 'reference'; return; }
      o.userData.h3yLayer = 'muscle'; o.userData.h3yMuscleKind = kind;
      selected.push(o);
    });
    if (!selected.length) throw Error('No recognized muscle/tendon meshes: ' + item.slug);
    if (item.meshNames && !item.meshNames.every(function (name) { return selected.some(function (o) { return o.name === name; }); })) throw Error('Missing declared muscle mesh');
    if (item.shader) {
      var provider = providers.get(item.shader);
      if (!provider) throw Error('Muscle shader provider unavailable: ' + item.shader);
      return await provider.prepare({ THREE: THREE, gltf: gltf, meshes: selected, item: item, renderer: renderer, quality: quality });
    }
    // Static PBR fallback: retain glTF colors/maps, skinning, morph targets, FIBER,
    // COLOR_0 and attachment attributes. No simulated shortening or fake weights.
    var materials = new Map();
    selected.forEach(function (o) {
      function adapt(src) {
        if (!src) return new THREE.MeshStandardMaterial({color: o.userData.h3yMuscleKind === 'tendon' ? 0xd3c4ac : 0x773b32, roughness: 0.64});
        if (!materials.has(src)) {
          var m = src.clone();
          if ('roughness' in m) m.roughness = Math.max(m.roughness || 0, 0.52);
          if ('metalness' in m) m.metalness = 0;
          m.userData.h3yMuscleShader = 'static-pbr';
          materials.set(src, m);
        }
        return materials.get(src);
      }
      o.material = Array.isArray(o.material) ? o.material.map(adapt) : adapt(o.material);
    });
    return {setQuality: function () {}, update: function () {}, dispose: function () {}};
  }
  window.H3YMuscleShader = { register: register, prepare: prepare, classify: classify };
})();
