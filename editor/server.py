"""NES Studio editor server (Python stdlib only).

  python3 editor/server.py [PROJECT_DIR] [--port 8765] [--projects FOLDER]

Serves the editor page on http://127.0.0.1:8765 and a small JSON API:
  GET  /api/project   the open project's project.json
  PUT  /api/project   save project.json (validated first)
  POST /api/build     build the ROM, returns {"ok", "log"}
  GET  /api/rom       download build/game.nes
  POST /api/run       open the ROM in an installed emulator
  GET  /api/projects  projects in the projects folder, recent ones, the open one
  GET  /api/browse    ?path=FOLDER: the folders in it, marking NES Studio projects
  POST /api/open      {"path"}: switch to another project folder
  POST /api/new       {"name"}: make a starter project in the projects folder
  POST /api/saveas    {"name", "project"}: save this project as a new one

New projects go in the projects folder (--projects, default projects/ here).
Recently opened projects are remembered in ~/.config/nes-studio/recent.json.
"""

import argparse
import json
import mimetypes
import os
import shutil
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build as builder  # noqa: E402
import project as proj  # noqa: E402
import workspace as ws  # noqa: E402

STATIC = os.path.join(HERE, "static")
EMULATORS = ("fceux", "mesen", "nestopia", "retroarch")
MAX_BODY = 4 * 1024 * 1024
RECENT_FILE = os.path.join(os.path.expanduser("~"), ".config", "nes-studio", "recent.json")


class Handler(BaseHTTPRequestHandler):
    workspace = None

    @property
    def project_dir(self):
        return self.workspace.current

    def log_message(self, fmt, *args):
        pass  # keep the terminal quiet

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path, ctype=None, download=None):
        if not os.path.isfile(path):
            return self.send_json({"error": "not found"}, 404)
        with open(path, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype or mimetypes.guess_type(path)[0]
                         or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        self.wfile.write(data)

    def project_path(self):
        return os.path.join(self.project_dir, "project.json")

    def rom_path(self):
        return os.path.join(self.project_dir, "build", "game.nes")

    def local_only(self):
        # The API writes files and starts programs; refuse cross-site requests.
        origin = self.headers.get("Origin")
        host = self.headers.get("Host", "")
        if origin and origin.split("//", 1)[-1] != host:
            self.send_json({"error": "cross-origin request refused"}, 403)
            return False
        return True

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        if length > MAX_BODY:
            raise ValueError("request too large")
        return json.loads(self.rfile.read(length) or b"{}")

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/projects":
            return self.send_json(self.workspace.listing())
        if path == "/api/browse":
            if not self.local_only():          # folder names are private: same page only
                return
            from urllib.parse import parse_qs, urlsplit
            where = parse_qs(urlsplit(self.path).query).get("path", [None])[0]
            try:
                return self.send_json(ws.browse(where, start=self.workspace.root))
            except ws.WorkspaceError as e:
                return self.send_json({"error": str(e)}, 400)
        if path == "/api/project":
            try:   # loading upgrades older project formats
                return self.send_json(proj.load(self.project_path()))
            except (OSError, ValueError, KeyError, TypeError) as e:
                return self.send_json({"error": f"can't open project.json: {e}"}, 500)
        if path == "/api/rom":
            name = os.path.basename(os.path.normpath(self.project_dir)) + ".nes"
            return self.send_file(self.rom_path(), "application/x-nes-rom", name)
        if path == "/":
            path = "/index.html"
        full = os.path.realpath(os.path.join(STATIC, path.lstrip("/")))
        if not full.startswith(STATIC + os.sep):
            return self.send_json({"error": "not found"}, 404)
        return self.send_file(full)

    def do_PUT(self):
        if not self.local_only():
            return
        if self.path != "/api/project":
            return self.send_json({"error": "not found"}, 404)
        length = int(self.headers.get("Content-Length", 0))
        if length > MAX_BODY:
            return self.send_json({"error": "project too large"}, 413)
        try:
            p = json.loads(self.rfile.read(length))
            proj.save(p, self.project_path())
        except (ValueError, KeyError, TypeError) as e:
            return self.send_json({"error": f"not saved: {e}"}, 400)
        self.send_json({"ok": True})

    def do_POST(self):
        if not self.local_only():
            return
        if self.path == "/api/build":
            log = []
            try:
                builder.build(self.project_dir, log)
                return self.send_json({"ok": True, "log": "\n".join(log)})
            except (builder.BuildError, proj.ProjectError, OSError, KeyError) as e:
                log.append(f"build failed: {e}")
                return self.send_json({"ok": False, "log": "\n".join(log)})
        if self.path in ("/api/open", "/api/new", "/api/saveas"):
            try:
                body = self.read_json()
                if self.path == "/api/open":
                    where = self.workspace.open(body.get("path"))
                elif self.path == "/api/new":
                    where = self.workspace.create(body.get("name"))
                else:
                    where = self.workspace.create(body.get("name"), body.get("project"))
            except (ws.WorkspaceError, ValueError, AttributeError, OSError) as e:
                return self.send_json({"ok": False, "error": str(e)}, 400)
            return self.send_json({"ok": True, "path": where})
        if self.path == "/api/run":
            rom = self.rom_path()
            if not os.path.isfile(rom):
                return self.send_json({"ok": False, "error": "build the ROM first"})
            for emu in EMULATORS:
                exe = shutil.which(emu)
                if exe:
                    subprocess.Popen([exe, rom], stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL, start_new_session=True)
                    return self.send_json({"ok": True, "emulator": emu})
            return self.send_json({"ok": False, "error":
                                   "no emulator found (try: sudo apt install fceux)"})
        self.send_json({"error": "not found"}, 404)


def lan_address():
    """This computer's address on the local network, or None (nothing is sent)."""
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.168.0.1", 9))     # UDP connect only picks a route
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser(description="NES Studio editor")
    ap.add_argument("project", nargs="?", default=os.path.join(ROOT, "projects", "demo"))
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--projects", default=os.path.join(ROOT, "projects"),
                    help="folder where new projects go (default: projects/ in NES Studio)")
    ap.add_argument("--host", default="127.0.0.1",
                    help="address to listen on; 0.0.0.0 lets phones on your network open the "
                         "editor (anyone on that network can then edit your projects)")
    args = ap.parse_args()
    project_dir = os.path.abspath(args.project)
    os.makedirs(project_dir, exist_ok=True)
    if not os.path.exists(os.path.join(project_dir, "project.json")):
        proj.save(proj.default_project(os.path.basename(project_dir)),
                  os.path.join(project_dir, "project.json"))
        print("created a new project in", project_dir)
    Handler.workspace = ws.Workspace(args.projects, project_dir, RECENT_FILE)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"NES Studio: http://127.0.0.1:{args.port}/  (project: {project_dir})")
    if args.host not in ("127.0.0.1", "localhost", "::1"):
        lan = lan_address()
        if lan:
            print(f"  on a phone on the same network: http://{lan}:{args.port}/")
        print("  note: anyone on this network can open and change your projects")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
