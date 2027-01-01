import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export interface RendererOptions {
  bloom?: boolean;
  outline?: boolean;
  pixelRatioCap?: number;
}

/** Builds a banded gradient map for MeshToonMaterial (flat, low-poly look). */
export function makeToonGradient(bands = 3): THREE.DataTexture {
  const data = new Uint8Array(bands * 4);
  for (let i = 0; i < bands; i++) {
    const v = Math.round((255 * (i + 1)) / bands);
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, bands, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const toonGradient = makeToonGradient(3);

/** Convenience: a toon material using the shared banded gradient. */
export function toonMaterial(color: THREE.ColorRepresentation, opts: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color, gradientMap: toonGradient, ...opts });
}

/** Renderer + post-processing. Call `setScene` when the active scene/camera changes. */
export class Renderer {
  readonly webgl: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  private renderPass: RenderPass;
  readonly bloomPass: UnrealBloomPass | null;
  readonly outlinePass: OutlinePass | null;
  private scene: THREE.Scene;
  private camera: THREE.Camera;

  constructor(readonly container: HTMLElement, opts: RendererOptions = {}) {
    this.webgl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio, opts.pixelRatioCap ?? 2));
    this.webgl.setSize(container.clientWidth, container.clientHeight);
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.webgl.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera();
    const size = new THREE.Vector2(container.clientWidth, container.clientHeight);

    this.composer = new EffectComposer(this.webgl);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.outlinePass = opts.outline === false ? null : new OutlinePass(size, this.scene, this.camera);
    if (this.outlinePass) {
      this.outlinePass.edgeStrength = 3;
      this.outlinePass.edgeThickness = 1;
      this.outlinePass.visibleEdgeColor.set('#ffffff');
      this.outlinePass.hiddenEdgeColor.set('#1a1a1a');
      this.composer.addPass(this.outlinePass);
    }

    this.bloomPass = opts.bloom === false ? null : new UnrealBloomPass(size, 0.6, 0.4, 0.85);
    if (this.bloomPass) this.composer.addPass(this.bloomPass);

    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', this.onResize);
  }

  get canvas(): HTMLCanvasElement {
    return this.webgl.domElement;
  }

  setScene(scene: THREE.Scene, camera: THREE.Camera): void {
    this.scene = scene;
    this.camera = camera;
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    if (this.outlinePass) {
      this.outlinePass.renderScene = scene;
      this.outlinePass.renderCamera = camera;
    }
    this.onResize();
  }

  /** Objects to draw an outline around (e.g. interact targets). */
  setOutlined(objects: THREE.Object3D[]): void {
    if (this.outlinePass) this.outlinePass.selectedObjects = objects;
  }

  render(): void {
    this.composer.render();
  }

  private onResize = (): void => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.webgl.setSize(w, h);
    this.composer.setSize(w, h);
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = w / Math.max(h, 1);
      this.camera.updateProjectionMatrix();
    }
  };

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.composer.dispose();
    this.webgl.dispose();
  }
}

/** Standard toon-style lighting rig: hemisphere fill + one shadow-casting sun. */
export function addToonLighting(scene: THREE.Scene, sunColor: THREE.ColorRepresentation = '#fff4e0'): THREE.DirectionalLight {
  const hemi = new THREE.HemisphereLight('#bcd7ff', '#2a2018', 0.7);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(sunColor, 2.2);
  sun.position.set(30, 50, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = sun.shadow.camera as THREE.OrthographicCamera;
  s.left = -60; s.right = 60; s.top = 60; s.bottom = -60; s.near = 1; s.far = 200;
  scene.add(sun);
  return sun;
}
