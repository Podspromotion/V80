/*
 * Regras da promoção, portão de idade e cronômetro.
 * Datas em horário de Brasília (UTC-03:00, sem horário de verão).
 */
(function () {
  var UNIT = 120; // preço normal, em R$
  var PAIR = 144; // 2 unidades na promoção, em R$
  var START = Date.parse("2026-12-05T00:00:00-03:00");
  var END = Date.parse("2026-12-15T23:59:00-03:00");

  // "before" antes do início, "active" durante, "after" depois do fim.
  function phase(now) {
    var t = now == null ? Date.now() : now;
    if (t < START) return "before";
    if (t < END) return "active";
    return "after";
  }

  // Preço de um pedido com `units` unidades, na fase atual.
  // Na promoção: pares a R$ 144 e uma unidade avulsa a R$ 120 (ver pendências).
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

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // Cronômetro com data fixa: mesmo tempo para todo visitante.
  function tick() {
    var p = phase();
    if (p !== document.body.dataset.phase) {
      document.body.dataset.phase = p;
      showByPhase(p);
      window.dispatchEvent(new CustomEvent("phasechange", { detail: p }));
    }

    document.querySelectorAll("[data-cd-label]").forEach(function (el) {
      el.textContent =
        p === "before" ? "A promoção começa em" : "A promoção termina em";
    });

    var target = p === "before" ? START : p === "active" ? END : null;
    if (target === null) return;

    var ms = Math.max(0, target - Date.now());
    var d = Math.floor(ms / 86400000);
    var h = Math.floor(ms / 3600000) % 24;
    var m = Math.floor(ms / 60000) % 60;
    var s = Math.floor(ms / 1000) % 60;

    document.querySelectorAll("[data-cd]").forEach(function (el) {
      var key = el.getAttribute("data-cd");
      el.textContent = key === "d" ? String(d) : pad(key === "h" ? h : key === "m" ? m : s);
    });
  }

  // Portão de idade: a pessoa precisa responder antes de ver o site.
  function gate() {
    var g = document.getElementById("age-gate");
    var main = document.getElementById("content");
    if (!g || !main) return;

    var ok = false;
    try {
      ok = sessionStorage.getItem("ageOk") === "1";
    } catch (e) {
      ok = false;
    }

    if (ok) {
      g.hidden = true;
      main.inert = false;
    } else {
      g.hidden = false;
      main.inert = true;
      document.getElementById("gate-yes").focus();
    }

    document.getElementById("gate-yes").addEventListener("click", function () {
      g.hidden = true;
      main.inert = false;
      try {
        sessionStorage.setItem("ageOk", "1");
      } catch (e) {
        /* sem armazenamento: pergunta de novo na próxima página */
      }
    });

    document.getElementById("gate-no").addEventListener("click", function () {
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
  };

  gate();
  tick();
  setInterval(tick, 1000);
})();
