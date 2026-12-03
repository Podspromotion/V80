/*
 * Efeitos de fundo: partículas de gelo sutis e o gatilho da entrada da página.
 */
(function () {
  var root = document.documentElement;

  // Entrada única: os títulos sobem quando as fontes carregam (ou após um tempo).
  var reveal = function () {
    root.classList.add("ready");
  };
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(reveal);
  }
  setTimeout(reveal, 1500);

  var canvas = document.getElementById("fx");
  if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var ctx = canvas.getContext("2d");
  var COLORS = ["234,245,239", "169,216,184", "255,77,94"];
  var dots = [];
  var w = 0;
  var h = 0;

  function size() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var n = Math.round(Math.min(70, (w * h) / 22000));
    dots = [];
    for (var i = 0; i < n; i++) {
      dots.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.6 + 0.4,
        vy: Math.random() * 0.25 + 0.05,
        vx: (Math.random() - 0.5) * 0.12,
        a: Math.random() * 0.5 + 0.15,
        c: COLORS[i % COLORS.length],
      });
    }
  }

  function frame() {
    ctx.clearRect(0, 0, w, h);
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      d.y -= d.vy;
      d.x += d.vx;
      if (d.y < -4) {
        d.y = h + 4;
        d.x = Math.random() * w;
      }
      if (d.x < -4) d.x = w + 4;
      if (d.x > w + 4) d.x = -4;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(" + d.c + "," + d.a + ")";
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener("resize", size);
  size();
  frame();
})();
