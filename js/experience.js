/*
 * Experiência guiada pela rolagem.
 * Um único palco 3D fixo acompanha a página. Cada capítulo só mexe no objeto S
 * (pose do produto, câmera e luz); o canvas desenha S quando ele muda.
 */
const gsap = window.gsap;
const { ScrollTrigger, SplitText, CustomEase } = window;
const IG = window.IGNITE;
const root = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const TAU = Math.PI * 2;

gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
CustomEase.create("out", "0.23, 1, 0.32, 1"); // ease-out forte (entradas)
CustomEase.create("inOut", "0.77, 0, 0.175, 1"); // ease-in-out forte (movimento na tela)

IG.expReady = true;

const stageEl = $("#stage");
const canvas = $("#v80");
const STILL = new URLSearchParams(location.search).has("still");
const reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
const mobileMQ = window.matchMedia("(max-width: 760px)");

// Estado único do produto. `alpha` é a opacidade por capítulo; `fade` apaga o palco no fim.
const S = {
  rotY: -0.5, tiltX: 0.08, camZ: 9, camY: 0, lookY: 0, posX: 0, modelY: 0,
  exposure: 0.12, light: -1.2, explode: 0, alpha: 1, fade: 1, lr: 1, lg: 1, lb: 1,
};

// Altura (no palco) das faces "Frente · IGNITE" e "Verso · WATERMELON ICE".
// Valores medidos no .glb; recalculados quando o modelo carrega.
const F = { front: -0.22, back: -0.28 };

let introPlayed = false;
let confirmPending = false;
let introTl = null;

// Cada capítulo tem sua animação do produto com atraso suave (scrub). Numa rolagem rápida
// por vários capítulos elas terminam fora de ordem e a última a terminar ganharia, mesmo
// sendo de um capítulo que não está na tela. Enquanto a rolagem assenta, todas são
// redesenhadas na ordem da página: a do capítulo atual fica por último e vale.
const sAnims = [];
let reconcileUntil = 0;
// Vale enquanto a rolagem acabou de mexer ou enquanto algum scrub ainda está alcançando
// a posição (num celular lento o alcance pode passar da janela de tempo fixa).
const catchingUp = () =>
  sAnims.some((a) => {
    const tw = a.scrollTrigger && a.scrollTrigger.getTween();
    return tw && tw.isActive();
  });
function reconcile() {
  if (!sAnims.length) return;
  const now = performance.now();
  // Mais um pouco depois do último alcance: o quadro em que o scrub termina também é corrigido.
  if (catchingUp()) reconcileUntil = Math.max(reconcileUntil, now + 300);
  if (now > reconcileUntil) return;
  // A primeira sempre (no topo ela devolve a pose do hero); as outras só se já começaram,
  // senão os valores iniciais dos capítulos de baixo sobrescreveriam o atual.
  sAnims.forEach((a, i) => {
    const p = a.progress();
    if (p > 0 || i === 0) a.progress(p > 0 ? 0 : 1, true).progress(p, true);
  });
}
// Só no computador (localhost): estado do palco visível no console para depurar.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__S = S;
let closeTl = null;

/* ---------- Palco 3D ---------- */

function webglOK() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) {
    return false;
  }
}

async function initScene() {
  const THREE = await import("three");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js");

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobileMQ.matches ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xa9d8b8, 0.7);
  rim.position.set(-4, 2, -5);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
  const pivot = new THREE.Group();
  scene.add(pivot);

  const parts = [];
  let last = "";
  let shownOpacity = -1;

  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    last = "";
  }
  resize();
  window.addEventListener("resize", resize);

  // Desenha só quando S muda e só quando o produto está visível.
  function tick() {
    reconcile();
    const opacity = S.alpha * S.fade;
    if (opacity !== shownOpacity) {
      canvas.style.opacity = opacity;
      shownOpacity = opacity;
    }
    if (opacity <= 0.001) return;

    const k = [S.rotY, S.tiltX, S.camZ, S.camY, S.lookY, S.posX, S.modelY, S.exposure, S.light, S.explode, S.lr, S.lg, S.lb]
      .map((v) => v.toFixed(4))
      .join();
    if (k === last) return;
    last = k;

    pivot.rotation.set(S.tiltX, S.rotY, 0);
    pivot.position.set(S.posX, S.modelY, 0);
    camera.position.set(0, S.camY, S.camZ);
    camera.lookAt(0, S.lookY, 0);
    key.position.set(Math.sin(S.light) * 6, 4, Math.cos(S.light) * 6);
    key.color.setRGB(S.lr, S.lg, S.lb);
    renderer.toneMappingExposure = S.exposure;
    for (const p of parts) p.obj.position.copy(p.base).addScaledVector(p.off, S.explode);
    renderer.render(scene, camera);
  }
  gsap.ticker.add(tick);

  const gltf = await new GLTFLoader().loadAsync("assets/ignite-v80-watermelon-ice.glb");
  const model = gltf.scene;
  model.updateMatrixWorld(true);

  const byName = (n) => {
    let found = null;
    model.traverse((o) => {
      if (!found && (o.userData.name === n || o.name === n)) found = o;
    });
    return found;
  };

  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const half = size.clone().multiplyScalar(0.5);

  // Vista explodida: cada peça se afasta pelo eixo em que ela está mais longe do centro.
  const rootNode = byName("IGNITE Watermelon Ice") || model;
  const dist = { x: size.x * 0.55, y: size.y * 0.35, z: size.z * 1.6 };
  rootNode.children.forEach((obj) => {
    const b = new THREE.Box3().setFromObject(obj);
    if (b.isEmpty()) return;
    const pc = b.getCenter(new THREE.Vector3());
    const n = { x: (pc.x - c.x) / half.x, y: (pc.y - c.y) / half.y, z: (pc.z - c.z) / half.z };
    const axis = ["x", "y", "z"].reduce((a, b2) => (Math.abs(n[b2]) > Math.abs(n[a]) ? b2 : a), "x");
    if (Math.abs(n[axis]) < 0.25) return; // o corpo fica parado
    const off = new THREE.Vector3();
    off[axis] = Math.sign(n[axis]) * dist[axis];
    parts.push({ obj, base: obj.position.clone(), off });
  });

  const s = 2.6 / Math.max(size.x, size.y, size.z);
  const faceY = (name, fallback) => {
    const o = byName(name);
    if (!o) return fallback;
    return (new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).y - c.y) * s;
  };
  F.front = faceY("Frente · IGNITE", F.front);
  F.back = faceY("Verso · WATERMELON ICE", F.back);

  model.scale.setScalar(s);
  model.position.copy(c).multiplyScalar(-s);
  model.traverse((o) => {
    if (o.isMesh && o.material && "envMapIntensity" in o.material) o.material.envMapIntensity = 1.35;
  });
  pivot.add(model);
  last = "";
  if (closeTl) closeTl.invalidate();
}

// Sem produto 3D os capítulos fixados ficariam vazios: a página passa para a versão
// estática (a mesma do movimento reduzido), com a foto do produto.
let no3d = false;
function sceneFailed() {
  if (no3d) return;
  no3d = true;
  root.classList.add("no3d");
  gsap.matchMediaRefresh();
}

/* ---------- Poses por capítulo ---------- */

// Celular (375×812, FOV vertical 28°): meia-altura visível = 0,249 × camZ e meia-largura
// = 0,46 × isso. O produto mede 2,6 de altura e ~1,4 de largura; com camZ ≥ 10 ele ocupa
// no máximo ~60% da largura. Os valores abaixo saem dessa conta, não de chute.
function poses(m) {
  const closeZ = m ? 4.6 : 2.7;
  const explodeZ = m ? 14 : 7.4;
  const P = {
    gate: { rotY: -0.5, tiltX: 0.08, camZ: m ? 13 : 9, camY: 0, lookY: 0, posX: 0, modelY: m ? 0.6 : 0, exposure: 0.12, light: -1.2, explode: 0, alpha: 1 },
    // Celular: produto entre o cabeçalho fixo (~10% da altura) e o meio da tela, título embaixo.
    hero: { rotY: -0.35, tiltX: 0.06, camZ: m ? 13.5 : 6.6, posX: m ? 0 : 1.55, modelY: m ? 1.3 : 0, light: 0.5 },
    spinA: { rotY: -0.35, tiltX: 0.06, camZ: m ? 11 : 7.2, posX: 0, modelY: m ? -0.1 : 0, light: 0.5 },
    spinB: { rotY: -0.35 + TAU, tiltX: 0.02, camZ: m ? 9.5 : 5.6, light: 0.5 + TAU },
    closeZ,
    explodeZ,
    closeEnd: { rotY: TAU * 1.5 + 0.7, tiltX: 0.1, camZ: explodeZ, posX: 0, modelY: 0, camY: 0, lookY: 0, alpha: 1 },
  };
  P.offer = { rotY: P.closeEnd.rotY + 0.6, tiltX: 0.1, camZ: m ? 14 : 6.4, posX: m ? 0 : 1.55, modelY: m ? 2.1 : 0, camY: 0, lookY: 0, alpha: m ? 0.25 : 1 };
  // Nos sabores o produto mostra só a frente (IGNITE): o verso diz "Watermelon Ice"
  // e não pode aparecer ao lado do nome de outro sabor.
  P.flav = { rotY: TAU * 2 - 0.45, tiltX: 0.12, camZ: m ? 12.5 : 8.6, posX: m ? 0 : 2.3, modelY: m ? -1.5 : -0.1, camY: 0, lookY: 0, alpha: 1 };
  P.flavSway = 0.9; // giro máximo durante os sabores, sem chegar ao verso
  // No fim o produto fica na metade de cima (abaixo do cabeçalho fixo) e o título + botão
  // na de baixo, sem se cobrirem.
  P.cta = { rotY: TAU * 3, tiltX: 0, camZ: 13.5, posX: 0, modelY: m ? 1.3 : 1.5, camY: 0, lookY: 0, alpha: 1 };
  return P;
}

const pick = (o, keys) => keys.reduce((r, k) => ((r[k] = o[k]), r), {});

/* ---------- Cor por capítulo ---------- */

function setTone(bg, light) {
  gsap.to(document.body, { backgroundColor: bg, duration: 0.8, ease: "power2.out", overwrite: "auto" });
  const [r, g, b] = gsap.utils.splitColor(light || "#ffffff");
  gsap.to(S, { lr: r / 255, lg: g / 255, lb: b / 255, duration: 0.8, ease: "power2.out", overwrite: "auto" });
}

function toneTriggers(skip) {
  $$("[data-bg]").forEach((sec) => {
    if (sec.classList.contains("panel") || skip.includes(sec)) return;
    const parent = sec.parentElement;
    const trigger = parent && parent.classList.contains("pin-spacer") ? parent : sec;
    ScrollTrigger.create({
      trigger,
      start: "top 50%",
      end: "bottom 50%",
      onToggle: (self) => self.isActive && setTone(sec.dataset.bg, sec.dataset.light),
    });
  });
}

/* ---------- Abertura: portão → luz acende → produto sobe → título ---------- */

function runIntro(full, P, hero) {
  if (introPlayed) return;
  introPlayed = true;
  const tl = (introTl = gsap.timeline({ defaults: { ease: "out" } }));
  const t0 = full ? 0.3 : 0;

  if (full) {
    const gate = $("#age-gate");
    gsap.set(gate, { display: "flex" });
    gsap.set(stageEl, { filter: "blur(16px) brightness(0.7)" });
    IG.unlock();
    tl.to(gate.children, { autoAlpha: 0, y: -12, duration: 0.35 }, 0)
      .to(gate, { autoAlpha: 0, duration: 0.8, ease: "power2.out" }, 0.15)
      .set(gate, { display: "none" })
      .to(stageEl, { filter: "blur(0px) brightness(1)", duration: 1.2, ease: "power2.out", clearProps: "filter" }, 0)
      .to(S, { exposure: 1.15, duration: 1.2, ease: "power2.out" }, 0);
  } else {
    tl.to(S, { exposure: 1.15, duration: 1, ease: "power2.out" }, 0);
  }

  // O produto sobe da profundidade enquanto a luz varre o corpo.
  tl.to(S, { ...pick(P.hero, ["rotY", "tiltX", "camZ", "posX", "modelY"]), duration: 1.4 }, t0)
    .to(S, { light: P.hero.light, duration: 1.4, ease: "inOut" }, t0)
    // O título entra quando o produto já fez ~60% do caminho.
    .to(hero.chars, { yPercent: 0, duration: 0.9, stagger: { amount: 0.4, ease: "power2.out" } }, t0 + 0.84)
    .to(hero.ghost, { autoAlpha: 1, duration: 1.2, ease: "power1.out" }, t0 + 0.84)
    .to(hero.support, { autoAlpha: 1, duration: 0.6, ease: "power1.out" }, t0 + 1.25);
}

function wireIntro(P, hero) {
  if (introPlayed) return;
  // Já confirmado: abre com a cortina só se o portão ainda estiver na tela.
  if (IG.ageConfirmed) runIntro(root.classList.contains("gate-open"), P, hero);
  else IG.onConfirm = () => runIntro(true, P, hero);
}

/* ---------- Versão completa ---------- */

function buildFull(m) {
  const P = poses(m);
  if (!introPlayed) Object.assign(S, P.gate);

  // Hero
  const heroSec = $(".hero");
  const heroTitle = $(".hero h1:not([hidden])");
  const heroSplit = SplitText.create(heroTitle, { type: "chars,words", mask: "chars" });
  const hero = {
    chars: heroSplit.chars,
    ghost: $(".ghost"),
    support: [$(".hero .lede:not([hidden])"), $(".hero-btn")],
  };
  gsap.set(heroTitle, { visibility: "visible" });
  if (!introPlayed) {
    gsap.set(hero.chars, { yPercent: 110 });
    gsap.set([hero.ghost, ...hero.support], { autoAlpha: 0 });
  } else {
    gsap.set([hero.ghost, ...hero.support], { autoAlpha: 1 });
  }

  // A palavra fantasma sobe mais devagar que a página (parallax).
  gsap.to(hero.ghost, {
    y: () => -window.innerHeight * 0.3,
    ease: "none",
    scrollTrigger: { trigger: heroSec, start: "top top", end: "bottom top", scrub: true, invalidateOnRefresh: true },
  });

  // Hero → giro: o produto vem para o centro.
  const kHero = ["rotY", "tiltX", "camZ", "posX", "modelY", "light"];
  gsap.timeline({
    scrollTrigger: { trigger: heroSec, start: "top top", end: "bottom top", scrub: 1 },
    defaults: { ease: "inOut", immediateRender: false },
  }).fromTo(S, pick(P.hero, kHero), pick(P.spinA, kHero));

  // Giro 360° fixado: rotação + aproximação + inclinação + luz orbitando.
  const ch1 = SplitText.create($('.spin .ch[data-ch="1"]'), { type: "chars,words", mask: "chars" });
  const ch2 = SplitText.create($('#front .ch[data-ch="2"]'), { type: "chars,words", mask: "chars" });
  const ch3 = SplitText.create($('.spin .ch[data-ch="3"]'), { type: "chars,words", mask: "chars" });
  const st = { amount: 0.5, ease: "power2.out" };
  gsap.timeline({
    scrollTrigger: { trigger: "#spin", start: "top top", end: m ? "+=150%" : "+=250%", pin: true, scrub: 1 },
    defaults: { ease: "none", immediateRender: false },
  })
    .fromTo(S, { rotY: P.spinA.rotY, light: P.spinA.light }, { rotY: P.spinB.rotY, light: P.spinB.light, duration: 10 }, 0)
    .fromTo(S, { camZ: P.spinA.camZ }, { camZ: P.spinB.camZ, duration: 10, ease: "sine.inOut" }, 0)
    .fromTo(S, { tiltX: P.spinA.tiltX }, { tiltX: 0.3, duration: 5, ease: "sine.inOut" }, 0)
    .fromTo(S, { tiltX: 0.3 }, { tiltX: P.spinB.tiltX, duration: 5, ease: "sine.inOut" }, 5)
    .fromTo(ch1.chars, { yPercent: 110 }, { yPercent: 0, duration: 0.9, stagger: st, ease: "out", immediateRender: true }, 0)
    .to(ch1.chars, { yPercent: -110, duration: 0.8, stagger: st, ease: "inOut" }, 2.6)
    .fromTo(ch2.chars, { yPercent: 110 }, { yPercent: 0, duration: 0.9, stagger: st, ease: "out", immediateRender: true }, 3.6)
    .to(ch2.chars, { yPercent: -110, duration: 0.8, stagger: st, ease: "inOut" }, 6)
    .fromTo(ch3.chars, { yPercent: 110 }, { yPercent: 0, duration: 0.9, stagger: st, ease: "out", immediateRender: true }, 7);

  // Close: frente → verso → peças se separam e voltam.
  // No verso a câmera sobe um pouco para pegar o símbolo junto com o nome do sabor.
  const backY = () => F.back + 0.3;
  if ($("#close")) {
    closeTl = gsap.timeline({
      scrollTrigger: { trigger: "#close", start: "top top", end: m ? "+=120%" : "+=200%", pin: true, scrub: 1 },
      defaults: { ease: "inOut", immediateRender: false },
    })
      .fromTo(
        S,
        { rotY: P.spinB.rotY, camZ: P.spinB.camZ, tiltX: P.spinB.tiltX, camY: 0, lookY: 0, modelY: P.spinA.modelY, exposure: 1.15 },
        { rotY: TAU, camZ: P.closeZ, tiltX: 0, camY: () => F.front, lookY: () => F.front, modelY: 0, exposure: 1.3, duration: 3 },
        0
      )
      .fromTo(
        S,
        { rotY: TAU, camY: () => F.front, lookY: () => F.front },
        { rotY: TAU * 1.5, camY: backY, lookY: backY, duration: 2.8 },
        3.6
      )
      .fromTo(
        S,
        { rotY: TAU * 1.5, camZ: P.closeZ, camY: backY, lookY: backY, tiltX: 0, exposure: 1.3, explode: 0 },
        { rotY: P.closeEnd.rotY, camZ: P.explodeZ, camY: 0, lookY: 0, tiltX: 0.25, exposure: 1.15, explode: 1, duration: 1.6 },
        7
      )
      .fromTo(S, { explode: 1, tiltX: 0.25 }, { explode: 0, tiltX: P.closeEnd.tiltX, duration: 1.4 }, 8.6);
  }

  // Oferta: o produto se afasta para o lado e deixa o preço à frente.
  const kOffer = ["rotY", "tiltX", "camZ", "posX", "modelY", "camY", "lookY", "alpha"];
  const fromOffer = $("#close") ? P.closeEnd : { ...P.closeEnd, rotY: P.spinB.rotY, camZ: P.spinB.camZ };
  gsap.timeline({
    scrollTrigger: { trigger: "#oferta", start: "top bottom", end: "top top", scrub: 1 },
    defaults: { ease: "inOut", immediateRender: false },
  }).fromTo(S, { ...pick(fromOffer, kOffer), explode: 0 }, { ...pick(P.offer, kOffer), explode: 0 });

  gsap.timeline({
    scrollTrigger: { trigger: "#oferta", start: "top top", end: m ? "+=40%" : "+=60%", pin: true, scrub: 1 },
    defaults: { ease: "none", immediateRender: false },
  }).fromTo(S, { rotY: P.offer.rotY }, { rotY: P.offer.rotY + 0.5 });

  offerCount();

  // Sabores: scroll horizontal fixado, um sabor por vez.
  gsap.timeline({
    scrollTrigger: { trigger: "#sabores", start: "top bottom", end: "top top", scrub: 1 },
    defaults: { ease: "inOut", immediateRender: false },
  }).fromTo(S, { ...pick(P.offer, kOffer), rotY: P.offer.rotY + 0.5 }, pick(P.flav, kOffer));

  const track = $("#sabores .track");
  const panels = $$("#sabores .panel");
  const hEnd = m ? "+=280%" : "+=420%";
  let current = -1;
  const toneAt = (i) => {
    if (i === current) return;
    current = i;
    setTone(panels[i].dataset.bg, panels[i].dataset.light);
  };
  const hTween = gsap.to(track, {
    x: () => -(track.scrollWidth - window.innerWidth),
    ease: "none",
    scrollTrigger: {
      trigger: "#sabores",
      start: "top top",
      end: hEnd,
      pin: true,
      scrub: 1,
      invalidateOnRefresh: true,
      // No fim exato do pin isActive já é false: o último sabor também precisa da sua cor.
      onUpdate: (self) =>
        (self.isActive || self.progress === 1) && toneAt(Math.round(self.progress * (panels.length - 1))),
    },
  });
  gsap.fromTo(
    S,
    { rotY: P.flav.rotY },
    { rotY: P.flav.rotY + P.flavSway, ease: "none", immediateRender: false, scrollTrigger: { trigger: "#sabores", start: "top top", end: hEnd, scrub: 1 } }
  );
  panels.forEach((panel) => {
    const split = SplitText.create($(".fl", panel), { type: "chars,words", mask: "chars" });
    gsap.from(split.chars, {
      yPercent: 110,
      ease: "out",
      stagger: { amount: 0.3, ease: "power2.out" },
      scrollTrigger: { trigger: panel, containerAnimation: hTween, start: "left 85%", end: "left 30%", scrub: 1 },
    });
  });
  // A cor do primeiro sabor chega junto com a seção.
  const flavorsSpacer = $("#sabores").parentElement;
  ScrollTrigger.create({
    trigger: flavorsSpacer,
    start: "top 50%",
    end: "bottom 50%",
    onToggle: (self) => {
      if (!self.isActive) return;
      current = -1;
      toneAt(Math.round(hTween.scrollTrigger.progress * (panels.length - 1)));
    },
  });

  // CTA final: o produto volta de frente, o título sobe uma vez.
  gsap.timeline({
    scrollTrigger: { trigger: "#cta", start: "top bottom", end: "top top", scrub: 1 },
    defaults: { ease: "inOut", immediateRender: false },
  }).fromTo(S, { ...pick(P.flav, kOffer), rotY: P.flav.rotY + P.flavSway }, pick(P.cta, kOffer));

  const ctaTitle = $("#cta h2:not([hidden])");
  const ctaSplit = SplitText.create(ctaTitle, { type: "words", mask: "words" });
  gsap.from(ctaSplit.words, {
    yPercent: 110,
    duration: 0.9,
    ease: "out",
    stagger: { amount: 0.2, ease: "power2.out" },
    scrollTrigger: { trigger: "#cta", start: "top 45%", toggleActions: "play none none reverse" },
  });

  // Fim da página: o palco apaga e para de desenhar.
  ScrollTrigger.create({
    trigger: ".end",
    start: "top 85%",
    onEnter: () => gsap.to(S, { fade: 0, duration: 0.4, ease: "power1.out", overwrite: "auto" }),
    onLeaveBack: () => gsap.to(S, { fade: 1, duration: 0.4, ease: "power1.out", overwrite: "auto" }),
  });

  // Partículas reagem à velocidade da rolagem.
  ScrollTrigger.create({ start: 0, end: "max", onUpdate: (self) => window.FX.boost(self.getVelocity()) });

  toneTriggers([$("#sabores")]);
  wireIntro(P, hero);

  // Rolou durante a abertura: ela termina na hora e a rolagem assume o produto.
  // Sem isso, o fim da abertura sobrescreve a pose que a rolagem já definiu.
  const settleIntro = () => {
    if (!introTl || introTl.progress() === 1) return;
    introTl.progress(1);
    ScrollTrigger.getAll().forEach((t) => {
      // progress() com o mesmo valor não redesenha: volta a 0 e reaplica.
      if (t.animation && t.vars.scrub && t.progress > 0) t.animation.progress(0, true).progress(t.progress, true);
    });
    reconcileUntil = performance.now() + 1400;
  };
  window.addEventListener("scroll", settleIntro, { passive: true });
  // Conexão lenta: a pessoa já rolou antes de a página montar. A abertura não volta o
  // produto para o hero; termina na hora e a rolagem decide a pose.
  if (window.scrollY > 4) settleIntro();

  // Animações do produto ligadas à rolagem, na ordem da página (ordem de criação).
  const touchesS = (a) =>
    (a.targets ? a.targets() : a.getChildren(true, true, false).flatMap((c) => c.targets())).includes(S);
  sAnims.length = 0;
  ScrollTrigger.getAll().forEach((t) => {
    if (t.vars.scrub && t.animation && touchesS(t.animation)) sAnims.push(t.animation);
  });
  const markScroll = () => (reconcileUntil = performance.now() + 1400);
  window.addEventListener("scroll", markScroll, { passive: true });
  // Remontou (virou o aparelho, cruzou 760px): desfazer a versão anterior devolve ao
  // produto valores antigos; a pose volta a sair da posição da rolagem, sem esperar rolar.
  // Não durante a abertura, que conduz o produto sozinha.
  if (introPlayed && !(introTl && introTl.isActive())) markScroll();

  return () => {
    window.removeEventListener("scroll", settleIntro);
    window.removeEventListener("scroll", markScroll);
    sAnims.length = 0;
  };
}

/* ---------- Oferta: R$ 240 riscado → contagem até R$ 144 → selo 40% OFF ---------- */

function offerCount() {
  if (IG.phase() !== "active") return;
  const num = $("#oferta [data-count]");
  const strike = $("#oferta .strike");
  const old = $("#oferta .old");
  const badge = $("#oferta .badge");
  num.textContent = "240";
  gsap.set([old, badge], { autoAlpha: 0 });
  gsap.set(strike, { scaleX: 0 });

  ScrollTrigger.create({
    trigger: "#oferta",
    start: "top 45%",
    once: true,
    onEnter: () => {
      const p = { v: 240 };
      gsap.timeline({ defaults: { ease: "out" } })
        .to(strike, { scaleX: 1, duration: 0.45 }, 0)
        .to(strike, { autoAlpha: 0, duration: 0.3, ease: "power1.out" }, 0.6)
        .to(p, { v: 144, duration: 1.2, ease: "power3.out", onUpdate: () => (num.textContent = String(Math.round(p.v))) }, 0.55)
        .to(old, { autoAlpha: 1, duration: 0.5, ease: "power1.out" }, 0.6)
        .fromTo(badge, { autoAlpha: 0, scale: 0.92 }, { autoAlpha: 1, scale: 1, duration: 0.4 }, 1.45);
    },
  });
}

/* ---------- Movimento reduzido: sem pin, sem giro, tudo visível ---------- */

function buildReduced() {
  root.classList.add("rm");
  const open = () => gsap.to("#age-gate", { autoAlpha: 0, duration: 0.3, ease: "power1.out", onComplete: IG.unlock });
  if (confirmPending) open();
  else IG.onConfirm = open;
  introPlayed = true;
  toneTriggers([]);
  // Sabores empilhados: cada um com a própria cor de fundo, parada (sem troca animada).
  const panels = $$("#sabores .panel");
  panels.forEach((p) => (p.style.backgroundColor = p.dataset.bg));
  return () => {
    root.classList.remove("rm");
    panels.forEach((p) => (p.style.backgroundColor = ""));
  };
}

/* ---------- Foto do produto (?still) para a imagem estática ---------- */

async function stillMode() {
  root.classList.add("still-mode");
  root.classList.remove("gate-open");
  Object.assign(S, { rotY: -0.45, tiltX: 0.12, camZ: 7, camY: 0, lookY: 0, posX: 0, modelY: 0, exposure: 1.15, light: 0.6, explode: 0, alpha: 1, fade: 1 });
  await initScene();
  window.__S = S; // só neste modo: ajuste fino do enquadramento pelo console
  window.__stillReady = true;
}

/* ---------- Início ---------- */

async function boot() {
  if (STILL) return stillMode();

  // A abertura conta a história desde o topo: ao recarregar, volta para o início.
  if (!reduceMQ.matches && "scrollRestoration" in history) {
    history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }

  // Se a pessoa clicar em "Sim" antes da página montar, a abertura roda assim que montar.
  if (!IG.ageConfirmed) {
    IG.onConfirm = () => {
      confirmPending = true;
      setTimeout(() => {
        if (!introPlayed) IG.unlock();
      }, 4000);
    };
  }

  if (!reduceMQ.matches) {
    if (webglOK()) initScene().catch(sceneFailed);
    else {
      no3d = true;
      root.classList.add("no3d");
    }
  }

  // Fontes primeiro: o SplitText precisa medir com a fonte certa.
  await Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 2500))]);

  const mm = gsap.matchMedia();
  mm.add(
    { mobile: "(max-width: 760px)", desktop: "(min-width: 761px)", reduce: "(prefers-reduced-motion: reduce)" },
    (ctx) => (ctx.conditions.reduce || no3d ? buildReduced() : buildFull(ctx.conditions.mobile))
  );
}

boot();
