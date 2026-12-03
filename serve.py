"""Servidor local para testar a landing (sem cache, para ver cada alteração na hora).

Uso: python serve.py   (abre em http://localhost:5500)
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    ThreadingHTTPServer(("127.0.0.1", 5500), partial(NoCache, directory=str(root))).serve_forever()
