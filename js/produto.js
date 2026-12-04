/*
 * Página de sabores: quantidade por sabor, total do pedido e checkout (pendente).
 * Regra da promoção (em site.js): cada par sai por R$ 144 e a unidade avulsa por R$ 120.
 */
(function () {
  var IG = window.IGNITE;
  var hasGsap = typeof window.gsap !== "undefined";
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var animate = hasGsap && !reduce;
  if (hasGsap) IG.expReady = true;

  var qty = {};
  var shownTotal = 0; // valor exibido agora (anima até o novo total)
  var totalTween = null;

  var sumUnits = document.getElementById("sum-units");
  var sumDetail = document.getElementById("sum-detail");
  var sumTotal = document.getElementById("sum-total");
  var checkout = document.getElementById("checkout");
  var checkoutMsg = document.getElementById("checkout-msg");

  function brl(v) {
    return "R$ " + v.toFixed(2).replace(".", ",");
  }

  function plural(n, one, many) {
    return n + " " + (n === 1 ? one : many);
  }

  // O número rola na direção do toque: no + o novo vem de baixo, no − vem de cima.
  function rollNumber(out, value, dir) {
    if (!animate) {
      out.innerHTML = "<span>" + value + "</span>";
      return;
    }
    var olds = Array.prototype.slice.call(out.children);
    var next = document.createElement("span");
    next.textContent = value;
    out.appendChild(next);

    olds.forEach(function (el) {
      gsap.killTweensOf(el);
      el.style.position = "absolute";
      el.style.left = "0";
      el.style.right = "0";
      el.style.top = "0";
      gsap.to(el, {
        yPercent: dir > 0 ? -100 : 100,
        opacity: 0,
        duration: 0.22,
        ease: "power3.out",
        onComplete: function () {
          if (el.parentNode) el.parentNode.removeChild(el);
        },
      });
    });
    gsap.fromTo(
      next,
      { yPercent: dir > 0 ? 100 : -100, opacity: 0 },
      { yPercent: 0, opacity: 1, duration: 0.22, ease: "power3.out" }
    );
  }

  function setTotal(value) {
    if (!animate) {
      shownTotal = value;
      sumTotal.textContent = brl(value);
      return;
    }
    if (totalTween) totalTween.kill();
    var proxy = { v: shownTotal };
    totalTween = gsap.to(proxy, {
      v: value,
      duration: 0.45,
      ease: "power3.out",
      onUpdate: function () {
        shownTotal = proxy.v;
        sumTotal.textContent = brl(Math.round(proxy.v * 100) / 100);
      },
      onComplete: function () {
        shownTotal = value;
        sumTotal.textContent = brl(value);
      },
    });
    // Pulso curto no total, só quando ele muda.
    gsap.fromTo(sumTotal, { scale: 1.06 }, { scale: 1, duration: 0.3, ease: "power3.out", overwrite: true });
  }

  function update() {
    var units = 0;
    Object.keys(qty).forEach(function (k) {
      units += qty[k];
    });
    var p = IG.price(units);

    if (units === 0) {
      sumUnits.textContent = "Nenhuma unidade";
      sumDetail.textContent = "Escolha pelo menos uma unidade.";
    } else {
      sumUnits.textContent = plural(units, "unidade", "unidades");
      if (IG.phase() === "active") {
        var parts = [];
        if (p.pairs) parts.push(plural(p.pairs, "par", "pares") + " a R$ 144");
        if (p.odd) parts.push("1 unidade avulsa a R$ 120");
        sumDetail.textContent =
          parts.join(" + ") + "." + (p.odd ? " Mais 1 unidade fecha outro par." : "");
      } else {
        sumDetail.textContent = plural(units, "unidade", "unidades") + " a R$ 120.";
      }
    }

    if (p.total !== shownTotal) setTotal(p.total);
    checkout.disabled = units === 0;
    if (units === 0) checkoutMsg.textContent = "";
  }

  function change(id, delta) {
    var before = qty[id] || 0;
    var after = Math.max(0, Math.min(99, before + delta));
    if (after === before) return;
    qty[id] = after;

    var row = document.querySelector('.row[data-flavor="' + id + '"]');
    rollNumber(row.querySelector("[data-out]"), after, delta);
    row.querySelector("[data-dec]").disabled = after === 0;
    row.classList.toggle("is-on", after > 0);
    update();
  }

  document.querySelector(".rows").addEventListener("click", function (e) {
    var btn = e.target.closest("button");
    if (!btn || btn.disabled) return;
    if (btn.hasAttribute("data-inc")) change(btn.getAttribute("data-inc"), 1);
    else if (btn.hasAttribute("data-dec")) change(btn.getAttribute("data-dec"), -1);
  });

  // Pedido pronto para o checkout quando ele existir.
  function order() {
    var items = [];
    document.querySelectorAll(".row").forEach(function (row) {
      var id = row.getAttribute("data-flavor");
      if (qty[id]) items.push({ flavor: row.querySelector(".name").textContent.trim(), units: qty[id] });
    });
    var units = items.reduce(function (a, i) {
      return a + i.units;
    }, 0);
    return { items: items, units: units, total: IG.price(units).total };
  }

  // Pagamento por Pix: o pedido vai na sessão para pagamento.html (que recalcula o total).
  // `n` marca este clique: um novo Comprar é um pedido novo, mesmo com os mesmos itens.
  window.startCheckout = function (o) {
    var json = JSON.stringify({
      items: o.items,
      units: o.units,
      n: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    });
    try {
      sessionStorage.setItem("ig-pedido", json);
      location.href = "pagamento.html";
    } catch (e) {
      // Aba sem sessionStorage: o pedido vai no endereço (pagamento.html valida tudo de novo).
      location.href = "pagamento.html#p=" + encodeURIComponent(json);
    }
  };

  checkout.addEventListener("click", function () {
    var o = order();
    if (!o.units) return;
    if (typeof window.startCheckout === "function") {
      window.startCheckout(o);
      return;
    }
    checkoutMsg.textContent = "Pagamento ainda não configurado.";
  });

  // A regra de preço muda na virada da promoção: recalcula na hora.
  window.addEventListener("phasechange", update);

  // Entrada da página: título por letras, depois texto e foto.
  var title = document.getElementById("picker-title");

  function intro(fromGate) {
    var tl = gsap.timeline();
    if (fromGate) {
      var gateEl = document.getElementById("age-gate");
      tl.to(gateEl, { opacity: 0, duration: 0.35, ease: "power2.out" });
      tl.add(function () {
        IG.unlock();
        gsap.set(gateEl, { clearProps: "opacity" });
      });
    }
    if (window.SplitText) {
      var split = SplitText.create(title, { type: "words,chars", mask: "chars" });
      gsap.set(title, { opacity: 1 });
      tl.from(split.chars, { yPercent: 110, duration: 0.8, ease: "power3.out", stagger: { amount: 0.35 } });
    } else {
      tl.set(title, { opacity: 1 });
    }
    tl.from(
      ".picker .lede:not([hidden]), .product-shot",
      { opacity: 0, y: 16, duration: 0.6, ease: "power3.out", stagger: 0.08 },
      "-=0.55"
    );
  }

  if (animate) {
    var start = function (fromGate) {
      var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      Promise.race([ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(function () {
        intro(fromGate);
      });
    };
    if (IG.ageConfirmed) start(false);
    else IG.onConfirm = function () { start(true); };
  } else {
    title.style.opacity = "1";
  }

  update();
})();
