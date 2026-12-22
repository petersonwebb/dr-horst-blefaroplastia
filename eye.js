// Cena do bloco 1: escaneamento 3D real da região do olho (Eye by Artec 3D, CC BY 3.0)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// linhas naturais da pálpebra (coordenadas no plano do rosto, olho no centro)
const CREASE = [[-.6, .07], [-.36, .15], [-.1, .18], [.15, .17], [.36, .1], [.48, .05]];
const SUBCILIARY = [[-.6, -.17], [-.35, -.26], [-.1, -.3], [.15, -.27], [.35, -.2]];

export async function createEye(canvas, { lowPower = false, url = './eye.glb', onProgress } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1.6 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), .04).texture;
  scene.environmentIntensity = .55;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9ddd8, 1.1));
  const key = new THREE.DirectionalLight(0xfff4ea, 1.1); key.position.set(-2, 3, 4); scene.add(key);

  const camera = new THREE.PerspectiveCamera(30, 1, .05, 50);
  const pivot = new THREE.Group(); scene.add(pivot);

  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  onProgress && onProgress(.3);
  // textura leve começa a baixar junto com a malha (antes era em sequência)
  const texP = new THREE.TextureLoader().loadAsync('./eye-tex-2k-t.webp');
  const b64 = (await import('./eye-model.js')).default; onProgress && onProgress(.7);
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
  const gltf = await loader.parseAsync(bin, ''); onProgress && onProgress(1);
  let mesh; gltf.scene.traverse(o => { if (o.isMesh) mesh = o; });
  const old = mesh.material;
  mesh.material = new THREE.MeshPhysicalMaterial({
    map: null, side: THREE.DoubleSide, color: 0xf6efea, vertexColors: true, transparent: true, depthWrite: true,
    roughness: .62, sheen: .35, sheenRoughness: .7, sheenColor: new THREE.Color(0xffc9b5), clearcoat: .08, clearcoatRoughness: .6,
  });
  const prep = t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; };
  mesh.material.map = prep(await texP); mesh.material.needsUpdate = true;
  // no desktop, a textura 4K entra depois, sem segurar a primeira imagem
  if (!lowPower) new THREE.TextureLoader().loadAsync('./eye-tex-t.webp').then(t => { const o = mesh.material.map; renderer.initTexture(prep(t)); mesh.material.map = t; o.dispose(); }).catch(() => {});
  pivot.add(gltf.scene);
  const box = new THREE.Box3().setFromObject(gltf.scene), bc = box.getCenter(new THREE.Vector3()), bs = box.getSize(new THREE.Vector3());

  // linhas de incisão projetadas sobre a superfície real
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, 0, -1);
  gltf.scene.updateMatrixWorld(true);
  const onSurface = (pts) => {
    const curve2 = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const out = [];
    for (const v of curve2.getSpacedPoints(80)) {
      ray.set(new THREE.Vector3(v.x, v.y, 3), down);
      const hit = ray.intersectObject(mesh, false)[0];
      if (hit) out.push(hit.point.clone().addScaledVector(hit.face.normal, .008));
    }
    const sm = out.map((p, i) => { const q = new THREE.Vector3(); let n = 0;
      for (let j = Math.max(0, i - 4); j <= Math.min(out.length - 1, i + 4); j++) { q.add(out[j]); n++; } return q.divideScalar(n); });
    return new THREE.CatmullRomCurve3(sm);
  };
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x3fd39a, transparent: true, opacity: 0, toneMapped: false });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const lines = [CREASE, SUBCILIARY].map(pts => {
    const c = onSurface(pts);
    const a = new THREE.Mesh(new THREE.TubeGeometry(c, 160, .0048, 8, false), lineMat);
    const b = new THREE.Mesh(new THREE.TubeGeometry(c, 160, .011, 8, false), glowMat);
    a.renderOrder = b.renderOrder = 2; pivot.add(a, b); return [a, b];
  });
  const draw = (i, f) => lines[i].forEach(m => m.geometry.setDrawRange(0, Math.floor(m.geometry.index.count * clamp(f) / 6) * 6));
  draw(0, 0); draw(1, 0);

  const st = { p: 0, tp: 0, gx: 0, gy: 0, tgx: 0, tgy: 0, w: 1, h: 1, t: 0, reduce: false, fx: .5, fy: .5, cfx: .5, cfy: .5, zoom: 1 };
  const cur = { yaw: 0, pitch: 0, dist: 8, tx: 0, ty: 0 };
  function resize(w, h) { st.w = w; st.h = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }

  let snap = true; // no próximo quadro vai direto à posição certa, sem animar até ela
  function update(dt) {
    dt = Math.min(.05, Math.max(0, dt || 0)); // nunca negativo: isso fazia o modelo disparar girando
    const now = snap || st.reduce; snap = false;
    st.t += dt;
    const k = now ? 1 : 1 - Math.pow(.02, dt);       // amortecimento geral
    st.p += (st.tp - st.p) * (now ? 1 : 1 - Math.pow(.004, dt));
    st.gx += (st.tgx - st.gx) * (now ? 1 : 1 - Math.pow(.05, dt)); st.gy += (st.tgy - st.gy) * (now ? 1 : 1 - Math.pow(.05, dt));
    const p = st.p;
    const a = ease(smooth(.1, .34, p));      // aproximação na pálpebra
    const b = ease(smooth(.42, .66, p));     // giro para o perfil
    const c = ease(smooth(.7, .95, p));      // afastamento final
    draw(0, smooth(.17, .3, p)); draw(1, smooth(.26, .36, p));
    const lv = smooth(.15, .19, p) * (1 - smooth(.44, .52, p)); lineMat.opacity = lv; glowMat.opacity = lv * .12;
    const hero = 1 - smooth(.04, .14, p);
    const idle = st.reduce ? 0 : Math.sin(st.t * .3);
    const target = {
      yaw: hero * (st.gx * .22 + idle * .03) + .62 * b - .3 * c,
      pitch: hero * (-st.gy * .14) + .05 + .06 * b - .02 * c,
      dist: (bs.y * 1.72 * (1 - a) + 3.1 * a + 1.4 * b + 3.2 * c) * st.zoom,
      tx: bc.x * (1 - a) * (1 - b) + bc.x * c + .1 * a - .2 * b * (1 - c),
      ty: bc.y * (1 - a) * (1 - b) + bc.y * c + .06 * a,
    };
    for (const key in target) cur[key] += (target[key] - cur[key]) * k;
    st.cfx += (st.fx - st.cfx) * k; st.cfy += (st.fy - st.cfy) * k;
    camera.setViewOffset(st.w, st.h, -(st.cfx - .5) * st.w, -(st.cfy - .5) * st.h, st.w, st.h);
    pivot.rotation.set(cur.pitch, cur.yaw, 0);
    camera.position.set(cur.tx, cur.ty, cur.dist); camera.lookAt(cur.tx, cur.ty, 0);
  }
  renderer.compile(scene, camera); // prepara os shaders antes da seção aparecer
  return {
    resize, render(dt) { update(dt); renderer.render(scene, camera); },
    setProgress: v => { st.tp = clamp(v); }, setGaze: (x, y) => { st.tgx = x; st.tgy = y; },
    setFocus: (x, y, now) => { st.fx = x; st.fy = y; if (now) { st.cfx = x; st.cfy = y; } }, setZoom: z => { st.zoom = z; }, setReduced: v => { st.reduce = v; },
    jump() { snap = true; }, get pose() { return { ...cur }; },
    get progress() { return st.p; }, size: bs,
  };
}
