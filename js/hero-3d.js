import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// O modelo gira 360° conforme a pessoa rola a seção #spin.
// Os textos "chapter" entram e saem junto com a rotação.
async function main() {
  var stage = document.getElementById("spin");
  var canvas = document.getElementById("v80");
  if (!stage || !canvas) return;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
  } catch (e) {
    canvas.remove(); // sem WebGL a página segue, só sem o 3D
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  var scene = new THREE.Scene();
  var pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  // Luz de destaque quente, para o brilho nas superfícies.
  var key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(3, 4, 5);
  scene.add(key);

  var camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  camera.position.set(0, 0, 6);

  var pivot = new THREE.Group();
  scene.add(pivot);

  var chapters = Array.prototype.slice.call(document.querySelectorAll(".chapter"));
  var progress = 0;
  var frame = 0;

  function setChapters(p) {
    chapters.forEach(function (el) {
      var from = parseFloat(el.getAttribute("data-from"));
      var to = parseFloat(el.getAttribute("data-to"));
      el.classList.toggle("on", p >= from && p < to);
    });
  }

  function draw() {
    pivot.rotation.y = progress * Math.PI * 2;
    renderer.render(scene, camera);
  }

  function schedule() {
    if (!frame) {
      frame = requestAnimationFrame(function () {
        frame = 0;
        draw();
      });
    }
  }

  function updateProgress() {
    var r = stage.getBoundingClientRect();
    var max = stage.offsetHeight - window.innerHeight;
    progress = Math.min(1, Math.max(0, -r.top / max));
    setChapters(progress);
    schedule();
  }

  function resize() {
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    schedule();
  }

  var gltf = await new GLTFLoader().loadAsync("assets/ignite-v80-watermelon-ice.glb");
  var model = gltf.scene;

  // Reflexos mais fortes nos materiais, para o efeito de vidro e plástico brilhante.
  model.traverse(function (obj) {
    if (obj.isMesh && obj.material && "envMapIntensity" in obj.material) {
      obj.material.envMapIntensity = 1.3;
    }
  });

  // Centraliza e ajusta o tamanho do produto no palco.
  var box = new THREE.Box3().setFromObject(model);
  var center = box.getCenter(new THREE.Vector3());
  var size = box.getSize(new THREE.Vector3());
  var scale = 2.6 / Math.max(size.x, size.y, size.z);
  model.scale.setScalar(scale);
  model.position.copy(center).multiplyScalar(-scale);
  pivot.add(model);

  new ResizeObserver(resize).observe(canvas);
  window.addEventListener("scroll", updateProgress, { passive: true });
  resize();
  updateProgress();
}

main().catch(function () {
  var canvas = document.getElementById("v80");
  if (canvas) canvas.remove();
});
