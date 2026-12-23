// SceneManager — WebGL renderer, camera, lights, IBL, optional bloom, quality presets.
// QUALITY: 'ultra' (bloom + shadows + dpr 2), 'standard' (shadows, dpr 1.5), 'eco' (no shadows, dpr 1).

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const QUALITY = {
  ultra: { dpr: 2, shadows: true, shadowSize: 2048, bloom: true, bloomStrength: 0.34, bloomRadius: 0.42, bloomThreshold: 0.9, antialias: true },
  standard: { dpr: 1.5, shadows: true, shadowSize: 1024, bloom: false, antialias: true },
  eco: { dpr: 1, shadows: false, shadowSize: 512, bloom: false, antialias: false },
};

export function createSceneManager(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10131a, 0.018);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 260);
  camera.position.set(0, 14, 22);
  camera.lookAt(0, 0, 0);

  // ---- IBL: procedural room environment gives crisp, cheap studio reflections.
  let pmrem = null;
  let envRT = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.55;
  } catch (err) {
    console.warn('[sceneManager] IBL unavailable:', err && err.message);
  }

  // ---- Lights (arena adds its own mood lights; these are the base key/rim).
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a1d24, 0.75);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(16, 26, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 4;
  key.shadow.camera.far = 80;
  key.shadow.camera.left = -26;
  key.shadow.camera.right = 26;
  key.shadow.camera.top = 22;
  key.shadow.camera.bottom = -22;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  scene.add(key.target);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 0.9);
  rim.position.set(-18, 14, -14);
  scene.add(rim);

  // ---- Post-processing (created lazily only when bloom quality is active).
  let composer = null;
  let bloomPass = null;
  let renderPass = null;
  let outputPass = null;

  const state = {
    quality: 'standard',
    width: 1,
    height: 1,
    shake: 0,
    shakeDecay: 6.5,
    time: 0,
    hitstop: 0,
    hitstopFrames: 0,
  };

  function buildComposer() {
    if (composer) return;
    composer = new EffectComposer(renderer);
    renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);
    bloomPass = new UnrealBloomPass(new THREE.Vector2(state.width, state.height), 0.34, 0.42, 0.9);
    composer.addPass(bloomPass);
    outputPass = new OutputPass();
    composer.addPass(outputPass);
  }

  function setQuality(q) {
    const cfg = QUALITY[q] || QUALITY.standard;
    state.quality = q in QUALITY ? q : 'standard';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.dpr));
    renderer.shadowMap.enabled = cfg.shadows;
    key.castShadow = cfg.shadows;
    if (key.shadow.mapSize.x !== cfg.shadowSize) {
      key.shadow.mapSize.set(cfg.shadowSize, cfg.shadowSize);
      if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
    }
    scene.traverse((o) => { if (o.isMesh && o.material) o.material.needsUpdate = true; });
    if (cfg.bloom) {
      buildComposer();
      bloomPass.strength = cfg.bloomStrength;
      bloomPass.radius = cfg.bloomRadius;
      bloomPass.threshold = cfg.bloomThreshold;
    } else if (composer) {
      composer.dispose();
      composer = null;
      bloomPass = null;
    }
    renderer.setSize(state.width, state.height, false);
    if (composer) composer.setSize(state.width, state.height);
  }

  function resize(w, h) {
    if (w == null || h == null) {
      const c = renderer.domElement;
      w = (c && c.clientWidth) || window.innerWidth || 1;
      h = (c && c.clientHeight) || window.innerHeight || 1;
    }
    state.width = Math.max(1, Math.floor(w) || 1);
    state.height = Math.max(1, Math.floor(h) || 1);
    camera.aspect = state.width / state.height;
    camera.updateProjectionMatrix();
    renderer.setSize(state.width, state.height, false);
    if (composer) composer.setSize(state.width, state.height);
  }

  function update(dt) {
    state.time += dt;
    if (state.shake > 0) {
      state.shake = Math.max(0, state.shake - state.shakeDecay * dt);
    }
  }

  /** Screen-space camera shake with the given strength (metres). */
  function addShake(amount) {
    state.shake = Math.min(0.9, Math.max(state.shake, amount));
  }

  const tmpOffset = new THREE.Vector3();
  function render() {
    // Shake is applied as a tiny post-offset so the camera rig keeps its own smoothing.
    if (state.shake > 0.001) {
      const t = state.time * 57.0;
      tmpOffset.set(Math.sin(t * 1.7) * state.shake, Math.sin(t * 2.3 + 1.1) * state.shake * 0.7, Math.cos(t * 1.9) * state.shake * 0.6);
      camera.position.add(tmpOffset);
      if (composer) composer.render();
      else renderer.render(scene, camera);
      camera.position.sub(tmpOffset);
    } else if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function dispose() {
    if (composer) composer.dispose();
    if (envRT) envRT.dispose();
    if (pmrem) pmrem.dispose();
    renderer.dispose();
  }

  function setFog(color, density) {
    scene.fog.color.setHex(color);
    scene.fog.density = density;
  }

  function setExposure(v) {
    renderer.toneMappingExposure = v;
  }

  const api = {
    renderer, scene, camera, lights: { hemi, key, rim },
    state, setQuality, resize, update, render, addShake, dispose, setFog, setExposure,
    get quality() { return state.quality; },
    get size() { return { w: state.width, h: state.height, aspect: state.width / state.height }; },
  };
  setQuality(opts.quality || 'standard');
  return api;
}
