// GLB Studio — optional custom .glb / .gltf models for players and the ball.
// Normalises height/origin, binds AnimationMixer clips, and lets HUD slots be swapped live.
// createGLBStudio(onLog) -> { loadUrl, loadFile, normalize, applyTo(meshApi, kind, model), clearSlot, update(dt), dispose }

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

export function createGLBStudio() {
  const models = new Map();      // kind -> { root, mixer, actions, url }
  const clipsByKind = new Map(); // kind -> gltf.animations
  const tmpBox = new THREE.Box3();

  function normalize(root, targetHeight = 1.85, rotY = 0) {
    root.updateMatrixWorld(true);
    tmpBox.setFromObject(root);
    const size = new THREE.Vector3();
    tmpBox.getSize(size);
    const h = Math.max(0.001, size.y);
    const s = targetHeight / h;
    root.scale.multiplyScalar(s);
    root.updateMatrixWorld(true);
    tmpBox.setFromObject(root);
    const c = new THREE.Vector3();
    tmpBox.getCenter(c);
    root.position.x -= c.x;
    root.position.z -= c.z;
    root.position.y -= tmpBox.min.y;
    root.rotation.y += rotY;
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = false;
        if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.7;
      }
    });
    return root;
  }

  function loadUrl(url, opts = {}) {
    return new Promise((resolve, reject) => {
      if (!url) { reject(new Error('empty url')); return; }
      loader.load(url, (gltf) => {
        try {
          const root = normalize(gltf.scene || gltf.scenes[0], opts.height ?? 1.85, opts.rotY ?? 0);
          const mixer = gltf.animations && gltf.animations.length ? new THREE.AnimationMixer(root) : null;
          const actions = {};
          if (mixer) {
            for (const clip of gltf.animations) {
              const a = mixer.clipAction(clip);
              actions[clip.name] = a;
            }
            const first = gltf.animations[0];
            actions[first.name].play();
          }
          resolve({ root, mixer, actions, clips: gltf.animations || [], url });
        } catch (err) { reject(err); }
      }, undefined, (err) => reject(err || new Error('glb load failed')));
    });
  }

  function loadFile(file, opts = {}) {
    const url = URL.createObjectURL(file);
    return loadUrl(url, opts).catch((e) => { URL.revokeObjectURL(url); throw e; });
  }

  /**
   * Swap a visual onto a playerMesh api ({group, dispose, anim}): the old procedural
   * body is hidden and the GLB group is parented to the same root, so world placement stays synced.
   */
  function applyTo(meshApi, kind, model) {
    if (!meshApi || !meshApi.group) return;
    clearSlot(kind, meshApi);
    const holder = new THREE.Group();
    holder.name = 'glb:' + kind;
    holder.add(model.root);
    // Hide the procedural body: everything except selection ring/marker groups (they carry materials).
    for (const child of meshApi.group.children) {
      if (child.isGroup && child.name !== 'glb:' + kind) child.visible = false;
    }
    meshApi.group.add(holder);
    models.set(kind, { ...model, holder });
    if (meshApi.anim) meshApi.anim.glbActive = true;
    return holder;
  }

  function clearSlot(kind, meshApi) {
    const m = models.get(kind);
    if (m && m.holder && m.holder.parent) m.holder.parent.remove(m.holder);
    if (meshApi) {
      for (const child of meshApi.group.children) if (child.isGroup) child.visible = true;
      if (meshApi.anim) meshApi.anim.glbActive = false;
    }
    models.delete(kind);
    clipsByKind.delete(kind);
  }

  function update(dt) {
    for (const m of models.values()) if (m.mixer) m.mixer.update(dt);
  }

  function dispose() {
    for (const [kind, m] of models) { clearSlot(kind, null); }
    for (const m of models.values()) if (m.mixer) m.mixer.stopAllAction();
    models.clear();
  }

  return { loadUrl, loadFile, normalize, applyTo, clearSlot, update, dispose, has: (k) => models.has(k) };
}
