(function () {
  var IG = window.IGNITE;
  var cart = {}; // sabor -> quantidade
  var checkoutBtn = document.getElementById("checkout");
  var msg = document.getElementById("checkout-msg");

  function totalUnits() {
    return Object.keys(cart).reduce(function (sum, k) {
      return sum + cart[k];
    }, 0);
  }

  function money(v) {
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function plural(n, one, many) {
    return n + " " + (n === 1 ? one : many);
  }

  function render() {
    var units = totalUnits();
    var p = IG.price(units);

    document.querySelectorAll("[data-out]").forEach(function (el) {
      el.textContent = String(cart[el.getAttribute("data-out")] || 0);
    });

    var promoActive = IG.phase() === "active";
    var unitsEl = document.getElementById("sum-units");
    var detailEl = document.getElementById("sum-detail");

    if (units === 0) {
      unitsEl.textContent = "Nenhuma unidade";
      detailEl.textContent = "Escolha pelo menos uma unidade.";
    } else {
      unitsEl.textContent = plural(units, "unidade", "unidades");
      if (promoActive) {
        var parts = [];
        if (p.pairs) parts.push(plural(p.pairs, "par a R$ 144", "pares a R$ 144"));
        if (p.odd) parts.push("1 unidade a R$ 120");
        detailEl.textContent = parts.join(" + ");
      } else {
        detailEl.textContent = units + " × R$ 120";
      }
    }

    document.getElementById("sum-total").textContent = money(p.total);
    checkoutBtn.disabled = units === 0;
  }

  document.addEventListener("click", function (e) {
    var inc = e.target.closest("[data-inc]");
    var dec = e.target.closest("[data-dec]");
    if (inc) {
      var f = inc.getAttribute("data-inc");
      cart[f] = (cart[f] || 0) + 1;
      render();
    } else if (dec) {
      var g = dec.getAttribute("data-dec");
      if (cart[g]) cart[g] -= 1;
      render();
    }
  });

  // Pagamento ainda não definido. Quando houver provedor, esta função
  // deve receber o pedido e redirecionar para o pagamento (ver pendências).
  checkoutBtn.addEventListener("click", function () {
    msg.textContent = "";
    var items = Object.keys(cart)
      .filter(function (k) {
        return cart[k] > 0;
      })
      .map(function (k) {
        return { flavor: k, qty: cart[k] };
      });
    var order = { items: items, total: IG.price(totalUnits()).total, currency: "BRL" };

    if (typeof window.startCheckout !== "function") {
      msg.textContent = "Pagamento ainda não configurado.";
      return;
    }
    Promise.resolve(window.startCheckout(order)).catch(function (err) {
      msg.textContent = (err && err.message) || "Não foi possível iniciar o pagamento.";
    });
  });

  window.addEventListener("phasechange", render);
  render();
})();
