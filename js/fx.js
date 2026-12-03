/*
 * Partículas de gelo ao fundo. Aceleram com a velocidade da rolagem (FX.boost).
 */
(function () {
  var canvas = document.getElementById("fx");
  window.FX = { boost: function () {} };
  if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var ctx = canvas.getContext("2d");
  var COLORS = ["234,245,239", "169,216,184", "255,77,94"];
  var dots = [];
  var w = 0;
  var h = 0;
  var speed = 1; // multiplicador atual
  var target = 1; // multiplicador pedido pela rolagem

  window.FX.boost = function (velocity) {
    target = 1 + Math.min(Math.abs(velocity) / 1200, 5);
  };

  function size() {
    var mobile = window.innerWidth <= 760;
    var dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var n = Math.round(Math.min(70, (w * h) / 22000) / (mobile ? 2 : 1));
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
    // o impulso da rolagem some aos poucos
    speed += (target - speed) * 0.12;
    target += (1 - target) * 0.06;

    ctx.clearRect(0, 0, w, h);
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      d.y -= d.vy * speed;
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
