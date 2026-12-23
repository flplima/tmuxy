// The laptop, the phone and the light, built from plain boxes. Neither device
// is a copy of a real one, and no model or logo is borrowed.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clipAt, cueAt, numberAt, smooth } from './timeline.js';

const SCREEN = { w: 3.04, h: 1.9 };
const PHONE = { w: 0.78, h: 1.69 };

const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.85, roughness: 0.38 });
const glass = new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0, roughness: 0.9 });
const keycap = new THREE.MeshStandardMaterial({ color: 0x111214, metalness: 0.1, roughness: 0.7 });

const box = (w, h, d, r, material) =>
  new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 6, r), material);

/** A flat panel with rounded corners, its texture stretched edge to edge. */
function panel(w, h, r) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2).absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0);
  s.lineTo(w / 2, h / 2 - r).absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2);
  s.lineTo(-w / 2 + r, h / 2).absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-w / 2, -h / 2 + r).absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5);
  const geometry = new THREE.ShapeGeometry(s, 12);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / w + 0.5, position.getY(i) / h + 0.5);
  }
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ toneMapped: false }));
}

function buildLaptop() {
  const laptop = new THREE.Group();
  const base = box(3.3, 0.11, 2.2, 0.05, metal);
  base.position.y = 0.055;
  laptop.add(base);

  const keys = new THREE.InstancedMesh(
    new RoundedBoxGeometry(0.17, 0.03, 0.15, 2, 0.012),
    keycap,
    70,
  );
  const m = new THREE.Matrix4();
  for (let i = 0; i < 70; i++) {
    keys.setMatrixAt(
      i,
      m.makeTranslation((i % 14) * 0.2 - 1.3, 0.115, Math.floor(i / 14) * 0.18 - 0.72),
    );
  }
  laptop.add(keys);
  const pad = box(
    1.05,
    0.012,
    0.62,
    0.006,
    new THREE.MeshStandardMaterial({ color: 0x34373c, metalness: 0.7, roughness: 0.3 }),
  );
  pad.position.set(0, 0.111, 0.62);
  laptop.add(pad);

  // The lid turns around the back edge of the base.
  const hinge = new THREE.Group();
  hinge.position.set(0, 0.1, -1.06);
  const shell = box(3.3, 2.14, 0.06, 0.03, metal);
  shell.position.set(0, 1.09, 0);
  const bezel = panel(3.24, 2.08, 0.05);
  bezel.material = glass;
  bezel.position.set(0, 1.09, 0.0305);
  const screen = panel(SCREEN.w, SCREEN.h, 0.02);
  screen.position.set(0, 1.1, 0.032);
  hinge.add(shell, bezel, screen);
  laptop.add(hinge);
  return { laptop, hinge, screen };
}

function buildPhone() {
  const phone = new THREE.Group();
  phone.add(box(PHONE.w + 0.07, PHONE.h + 0.07, 0.09, 0.044, metal));
  const face = panel(PHONE.w + 0.05, PHONE.h + 0.05, 0.1);
  face.material = glass;
  face.position.z = 0.0455;
  const screen = panel(PHONE.w, PHONE.h, 0.08);
  screen.position.z = 0.047;
  phone.add(face, screen);
  return { phone, screen };
}

/** The clips' frames as textures: /frames/index.json says how many each has. */
async function clipPlayer(renderer) {
  const { fps, counts } = await (await fetch('/frames/index.json')).json();
  const loader = new THREE.ImageLoader();
  const textures = new Map();
  const shown = new Map();

  return async function show(mesh, clip) {
    if (!clip) return mesh.material.color.set(0x050506);
    const { name, second } = clip;
    const index = Math.min(counts[name], Math.max(1, Math.round(second * fps) + 1));
    if (!textures.has(name)) {
      const texture = new THREE.Texture();
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textures.set(name, texture);
    }
    const texture = textures.get(name);
    if (shown.get(name) !== index) {
      texture.image = await loader.loadAsync(`/frames/${name}/${index}.jpg`);
      texture.needsUpdate = true;
      shown.set(name, index);
    }
    if (mesh.material.map !== texture) {
      mesh.material.map = texture;
      mesh.material.needsUpdate = true;
    }
    mesh.material.color.set(0xffffff);
  };
}

const FOV = 30;
const REST_LID = 106;
const rad = THREE.MathUtils.degToRad;

/** Where a point of a screen is, and which way the screen faces, at rest. */
function screenPoint(on, x, y, stand) {
  if (on === 'phone') {
    const point = new THREE.Vector3((x - 0.5) * PHONE.w, (0.5 - y) * PHONE.h, 0.05)
      .applyEuler(new THREE.Euler(rad(-stand.lean), rad(stand.turn), 0))
      .add(new THREE.Vector3(...stand.at));
    return { point, tilt: 0, width: PHONE.w };
  }
  const tilt = rad(REST_LID - 90);
  const point = new THREE.Vector3((x - 0.5) * SCREEN.w, 1.1 + (0.5 - y) * SCREEN.h, 0.032)
    .applyAxisAngle(new THREE.Vector3(1, 0, 0), -tilt)
    .add(new THREE.Vector3(0, 0.1, -1.06));
  return { point, tilt, width: SCREEN.w };
}

function cameraPose({ on, x, y, wide, side, above }, stand, aspect, push) {
  const { point, tilt, width } = screenPoint(on, x, y, stand);
  const distance = (wide * width * push) / (2 * Math.tan(rad(FOV / 2)) * aspect);
  const away = new THREE.Vector3(0, 0, distance).applyEuler(
    new THREE.Euler(-tilt - rad(above), rad(side), 0, 'YXZ'),
  );
  return { position: away.add(point), target: point };
}

/** The scene for `film`, the tracks of one of films/, drawn into `canvas`. */
export async function buildScene(canvas, width, height, film) {
  const { CAMERA, LAPTOP_CLIPS, LAPTOP_DROP, LID, PHONE_CLIPS, PHONE_RISE, PHONE_STAND } = film;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08090a);
  scene.fog = new THREE.Fog(0x08090a, 9, 18);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  const lamp = new THREE.SpotLight(0xffffff, 60, 0, 0.6, 0.8);
  lamp.position.set(3, 6, 4);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0005;
  // tmuxy's green, as the only colour in the room.
  const accent = new THREE.PointLight(0x00cd00, 5, 9);
  accent.position.set(-2.8, 1.7, -2.6);
  scene.add(lamp, accent);

  const { laptop, hinge, screen: laptopScreen } = buildLaptop();
  const { phone, screen: phoneScreen } = buildPhone();
  scene.add(laptop, phone);
  scene.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = o.material.isMeshStandardMaterial === true;
  });

  const show = await clipPlayer(renderer);
  const aspect = width / height;
  const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.05, 60);

  function aim(t) {
    const { before, value, x, held } = cueAt(CAMERA, t);
    // A slow push in while a view is held, unless it is the film's only one.
    const push = CAMERA.length > 1 ? 1 - 0.012 * held : 1;
    const from = cameraPose(before, PHONE_STAND, aspect, 1);
    const to = cameraPose(value, PHONE_STAND, aspect, push);
    const k = smooth(x);
    camera.position.lerpVectors(from.position, to.position, k);
    camera.lookAt(from.target.lerp(to.target, k));
  }

  /** Draw the scene at `t`. */
  async function draw(t) {
    aim(t);
    hinge.rotation.x = rad(90 - numberAt(LID, t));
    const drop = numberAt(LAPTOP_DROP, t);
    laptop.position.y = -drop;
    laptop.rotation.y = drop * 0.12;
    laptop.visible = drop < 3.3;
    const rise = numberAt(PHONE_RISE, t);
    phone.position
      .set(...PHONE_STAND.at)
      .add(new THREE.Vector3(1.6 * (1 - rise), -2.6 * (1 - rise), 0));
    phone.rotation.set(
      rad(-PHONE_STAND.lean),
      rad(PHONE_STAND.turn - 75 * (1 - rise)),
      rad(-14) * (1 - rise),
    );
    phone.visible = rise > 0.01;
    await Promise.all([
      show(laptopScreen, clipAt(LAPTOP_CLIPS, t)),
      show(phoneScreen, clipAt(PHONE_CLIPS, t)),
    ]);
    renderer.render(scene, camera);
  }

  /** Where a point of a screen is in the last drawn frame, in pixels. */
  function project(on, x, y) {
    const { point } = screenPoint(on, x, y, PHONE_STAND);
    point.project(camera);
    return [((point.x + 1) / 2) * width, ((1 - point.y) / 2) * height];
  }
  return { draw, project };
}
