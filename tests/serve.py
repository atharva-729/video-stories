"""A quiet static server for the tests (python tests/serve.py <port> <dir>)."""
import functools, http.server, sys
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header("Cache-Control", "no-store"); super().end_headers()
port, root = int(sys.argv[1]), sys.argv[2]
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Q, directory=root)).serve_forever()
