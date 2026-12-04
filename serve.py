"""Servidor local para testar a landing (sem cache, para ver cada alteração na hora).

Uso: python serve.py   (abre em http://127.0.0.1:5500)

Simulações só deste servidor (o site publicado não tem nada disso):
  ?simular=rm          como se o aparelho pedisse movimento reduzido
  ?simular=sem-webgl   como se o navegador não tivesse WebGL
  ?simular=sem-modelo  o arquivo do produto 3D falha ao carregar
  ?simular=sem-pix     o pagamento não encontra credencial Pix ativa
  ?simular=sem-cdn     os módulos da CDN do pagamento não carregam
  ?simular=sem-storage a aba bloqueia o sessionStorage
Dá para juntar: ?simular=rm,sem-webgl
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

# Roda antes de qualquer script da página.
PATCHES = {
    "rm": (
        "(function(){var mm=window.matchMedia.bind(window);"
        "window.matchMedia=function(q){"
        "if(/prefers-reduced-motion:\\s*reduce/.test(q)){var n=function(){};"
        "return{matches:true,media:q,onchange:null,addListener:n,removeListener:n,"
        "addEventListener:n,removeEventListener:n,dispatchEvent:function(){return false}}}"
        "return mm(q)}})();"
    ),
    "sem-webgl": (
        "(function(){var g=HTMLCanvasElement.prototype.getContext;"
        "HTMLCanvasElement.prototype.getContext=function(t){"
        "if(/webgl/i.test(t))return null;return g.apply(this,arguments)}})();"
    ),
    # Pagamento: como se não houvesse credencial Pix ativa (js/supa.js só honra no localhost).
    "sem-pix": "window.__SIM_SEM_PIX=true;",
    # Pagamento: os módulos da CDN (supabase-js e gerador de QR) não carregam.
    "sem-cdn": (
        '</script><script type="importmap">{"imports":{'
        '"https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm":"/nao-existe.js",'
        '"https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs":"/nao-existe.js"'
        "}}</script><script>"
    ),
    # Aba que bloqueia o armazenamento da sessão (sessionStorage lança erro).
    "sem-storage": (
        "Object.defineProperty(window,'sessionStorage',{configurable:true,"
        "get:function(){throw new DOMException('bloqueado','SecurityError')}});"
    ),
}


class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        url = urlsplit(self.path)
        # ?simular=sem-modelo: o modelo 3D não carrega (testa a troca para a versão estática).
        referer = self.headers.get("Referer", "")
        if url.path.endswith(".glb") and "sem-modelo" in referer:
            return self.send_error(404)
        wanted = [s for v in parse_qs(url.query).get("simular", []) for s in v.split(",")]
        patches = [PATCHES[s] for s in wanted if s in PATCHES]
        page = url.path.lstrip("/") or "index.html"
        root = Path(self.directory).resolve()
        file = (root / page).resolve()
        inside = root in file.parents
        if not patches or not page.endswith(".html") or not inside or not file.is_file():
            return super().do_GET()

        html = file.read_text(encoding="utf-8")
        script = "<script>" + "".join(patches) + "</script>"
        html = html.replace("<head>", "<head>\n  " + script, 1)
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    ThreadingHTTPServer(("127.0.0.1", 5500), partial(NoCache, directory=str(root))).serve_forever()
