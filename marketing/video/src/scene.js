// The laptop, the phone and the light, built from plain boxes. Neither device
// is a copy of a real one, and no model or logo is borrowed.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { at, LAPTOP_SCREEN, PHONE_SCREEN, screenAt, STILLS, TRACKS } from './timeline.js';

const SCREEN = { w: 3.04, h: 1.9 };
const PHONE = { w: 0.78, h: 1.69 };

const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.85, roughness: 0.38 });
const glass = new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0.2, roughness: 0.25 });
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

async function loadStills(renderer) {
  const loader = new THREE.TextureLoader();
  const entries = await Promise.all(
    STILLS.map(async (name) => {
      const texture = await loader.loadAsync(`/screens/${name}.png`);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return [name, texture];
    }),
  );
  return new Map(entries);
}

export async function buildScene(canvas, width, height) {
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
  scene.fog = new THREE.Fog(0x08090a, 8, 17);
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

  const desk = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0x0d0e10, metalness: 0.3, roughness: 0.55 }),
  );
  desk.rotation.x = -Math.PI / 2;
  scene.add(desk);

  const { laptop, hinge, screen: laptopScreen } = buildLaptop();
  const { phone, screen: phoneScreen } = buildPhone();
  scene.add(laptop, phone);
  scene.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = o.material.isMeshStandardMaterial === true;
  });

  const stills = await loadStills(renderer);
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 60);
  const show = (mesh, name) => {
    mesh.material.map = name ? stills.get(name) : null;
    mesh.material.color.set(name ? 0xffffff : 0x050506);
    mesh.material.needsUpdate = true;
  };

  return function draw(t) {
    camera.position.set(...at(TRACKS.camera, t));
    camera.lookAt(...at(TRACKS.target, t));
    hinge.rotation.x = THREE.MathUtils.degToRad(90 - at(TRACKS.lid, t));
    phone.position.set(...at(TRACKS.phone, t));
    phone.rotation.y = THREE.MathUtils.degToRad(at(TRACKS.phoneTurn, t));
    phone.visible = phone.position.y > -1.2;
    show(laptopScreen, screenAt(LAPTOP_SCREEN, t));
    show(phoneScreen, screenAt(PHONE_SCREEN, t));
    renderer.render(scene, camera);
  };
}
