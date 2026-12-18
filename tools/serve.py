#!/usr/bin/env python3
"""Preview the site on this computer.

    python3 tools/serve.py          then open http://127.0.0.1:5252

It is Python's built-in file server with one change: it tells the browser not
to keep copies of files, so an edit always shows on the next reload.
"""
import functools
import http.server
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5252


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Handler, directory=str(ROOT)))
    print(f"Serving {ROOT} at http://127.0.0.1:{PORT}")
    server.serve_forever()
