/*
 * Regras da promoção, portão de idade e cronômetro.
 * Datas em horário de Brasília (UTC-03:00, sem horário de verão).
 */
(function () {
  var UNIT = 120; // preço normal, em R$
  var PAIR = 144; // 2 unidades na promoção, em R$
  var START = Date.parse("2026-12-05T00:00:00-03:00");
  var END = Date.parse("2026-12-15T23:59:00-03:00");
  var root = document.documentElement;

  // Só para testar no computador (localhost): ?agora=2026-12-08T12:00 simula outra data.
  // No site publicado o parâmetro é ignorado.
  var offset = 0;
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    var fake = new URLSearchParams(location.search).get("agora");
    var at = fake ? Date.parse(fake + (/[zZ]|[+-]\d\d:\d\d$/.test(fake) ? "" : "-03:00")) : NaN;
    if (!isNaN(at)) offset = at - Date.now();
  }

  function now() {
    return Date.now() + offset;
  }

  // "before" antes do início, "active" durante, "after" depois do fim.
  function phase(at) {
    var t = at == null ? now() : at;
    if (t < START) return "before";
    if (t < END) return "active";
    return "after";
  }

  // Preço de um pedido com `units` unidades na fase atual.
  // Na promoção: cada par sai por R$ 144 e a unidade avulsa por R$ 120.
  function price(units) {
    if (phase() === "active") {
      var pairs = Math.floor(units / 2);
      var odd = units % 2;
      return { total: pairs * PAIR + odd * UNIT, pairs: pairs, odd: odd };
    }
    return { total: units * UNIT, pairs: 0, odd: units };
  }

  // Mostra só os blocos cujo data-show contém a fase atual.
  function showByPhase(p) {
    document.querySelectorAll("[data-show]").forEach(function (el) {
      var phases = el.getAttribute("data-show").split(" ");
      el.hidden = phases.indexOf(p) === -1;
    });
  }

  // Dígitos do cronômetro: só o dígito que mudou rola (largura fixa, sem pulo).
  function setDigits(el, str) {
    if (el.getAttribute("data-v") === str) return;
    var first = !el.hasAttribute("data-v") || el.children.length !== str.length;
    el.setAttribute("data-v", str);

    if (first) {
      el.innerHTML = "";
      for (var i = 0; i < str.length; i++) {
        var dg = document.createElement("span");
        dg.className = "dg";
        var s = document.createElement("span");
        s.textContent = str[i];
        dg.appendChild(s);
        el.appendChild(dg);
      }
      return;
    }

    for (var j = 0; j < str.length; j++) {
      var box = el.children[j];
      var current = box.lastElementChild;
      if (current.textContent === str[j]) continue;
      var next = document.createElement("span");
      next.className = "enter";
      next.textContent = str[j];
      current.className = "leave";
      box.appendChild(next);
      setTimeout(
        (function (old) {
          return function () {
            if (old.parentNode) old.parentNode.removeChild(old);
          };
        })(current),
        340
      );
    }
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // Cronômetro com data fixa: o mesmo tempo para todo visitante.
  function tick() {
    var p = phase();
    if (p !== document.body.dataset.phase) {
      document.body.dataset.phase = p;
      showByPhase(p);
      window.dispatchEvent(new CustomEvent("phasechange", { detail: p }));
    }

    document.querySelectorAll("[data-cd-label]").forEach(function (el) {
      el.textContent = p === "before" ? "A promoção começa em" : "A promoção termina em";
    });

    var target = p === "before" ? START : p === "active" ? END : null;
    if (target === null) return;

    var ms = Math.max(0, target - now());
    var values = {
      d: pad(Math.floor(ms / 86400000)),
      h: pad(Math.floor(ms / 3600000) % 24),
      m: pad(Math.floor(ms / 60000) % 60),
      s: pad(Math.floor(ms / 1000) % 60),
    };

    document.querySelectorAll("[data-cd]").forEach(function (el) {
      setDigits(el, values[el.getAttribute("data-cd")]);
    });
  }

  // Libera a página: tira a trava de rolagem e o bloqueio do conteúdo.
  function unlock() {
    root.classList.remove("gate-open");
    var main = document.getElementById("content");
    if (main) main.inert = false;
  }

  // Portão de idade. A página pode assumir a animação de abertura com IGNITE.onConfirm.
  function gate() {
    var ok = false;
    try {
      ok = sessionStorage.getItem("ageOk") === "1";
    } catch (e) {
      ok = false;
    }
    window.IGNITE.ageConfirmed = ok;

    var g = document.getElementById("age-gate");
    var main = document.getElementById("content");
    if (!g || !main) return;

    if (ok) {
      unlock();
    } else {
      main.inert = true;
      var yes = document.getElementById("gate-yes");
      if (yes) yes.focus();
    }

    document.getElementById("gate-yes").addEventListener("click", function () {
      try {
        sessionStorage.setItem("ageOk", "1");
      } catch (e) {
        /* sem armazenamento: pergunta de novo na próxima página */
      }
      window.IGNITE.ageConfirmed = true;
      if (typeof window.IGNITE.onConfirm === "function") window.IGNITE.onConfirm();
      else unlock();
    });

    document.getElementById("gate-no").addEventListener("click", function () {
      root.className = "js";
      document.body.innerHTML =
        '<main class="blocked"><h1>Acesso não permitido</h1>' +
        "<p>Este site é apenas para maiores de 18 anos.</p></main>";
      try {
        window.close();
      } catch (e) {
        /* o navegador pode não permitir fechar a aba */
      }
    });
  }

  window.IGNITE = {
    UNIT: UNIT,
    PAIR: PAIR,
    START: START,
    END: END,
    phase: phase,
    price: price,
    unlock: unlock,
    ageConfirmed: false,
    onConfirm: null,
    expReady: false,
  };

  tick();
  gate();
  setInterval(tick, 1000);

  // Se a parte animada não carregar (CDN fora do ar), o conteúdo aparece mesmo assim.
  setTimeout(function () {
    if (!window.IGNITE.expReady) root.classList.add("no-exp");
  }, 5000);
})();
