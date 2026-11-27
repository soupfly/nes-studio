"""Which project the editor has open, the projects it can offer, and recents.

A project is a folder with a project.json in it. The workspace knows one
"projects folder" (new projects go there, and every project in it is listed)
and remembers recently opened projects elsewhere in a small JSON file.
"""

import json
import os
import re

import project as proj

MAX_RECENT = 10


class WorkspaceError(ValueError):
    pass


def slug(name):
    """'Castle Quest!' -> 'castle-quest', for folder names."""
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s[:40].strip("-") or "project"


def _summary(path):
    """Name and last-saved time for a project folder, or None if it isn't one."""
    pj = os.path.join(path, "project.json")
    if not os.path.isfile(pj):
        return None
    try:
        with open(pj, encoding="utf-8") as f:
            name = json.load(f).get("name") or os.path.basename(path)
    except (OSError, ValueError, AttributeError):
        name = os.path.basename(path) + " (unreadable)"
    return {"name": str(name), "path": path, "modified": os.path.getmtime(pj)}


class Workspace:
    def __init__(self, projects_root, current, recent_file=None):
        self.root = os.path.abspath(os.path.expanduser(projects_root))
        self.recent_file = recent_file
        self.current = os.path.abspath(current)
        self.recent = self._load_recent()
        self._remember(self.current)

    # ---------------------------------------------------------- recents

    def _load_recent(self):
        if not self.recent_file:
            return []
        try:
            with open(self.recent_file, encoding="utf-8") as f:
                items = json.load(f)
            return [p for p in items if isinstance(p, str)][:MAX_RECENT]
        except (OSError, ValueError):
            return []

    def _remember(self, path):
        self.recent = [path] + [p for p in self.recent if p != path][:MAX_RECENT - 1]
        if not self.recent_file:
            return
        try:
            os.makedirs(os.path.dirname(self.recent_file), exist_ok=True)
            with open(self.recent_file, "w", encoding="utf-8") as f:
                json.dump(self.recent, f, indent=1)
        except OSError:
            pass            # not worth failing an open over

    # ---------------------------------------------------------- queries

    def listing(self):
        """Projects in the projects folder, recents outside it, and the current one."""
        here = []
        if os.path.isdir(self.root):
            for entry in sorted(os.listdir(self.root)):
                info = _summary(os.path.join(self.root, entry))
                if info:
                    here.append(info)
        inside = {p["path"] for p in here}
        recent = [info for info in (_summary(p) for p in self.recent)
                  if info and info["path"] not in inside]
        return {"current": self.current, "folder": self.root, "projects": here, "recent": recent}

    # ---------------------------------------------------------- actions

    def open(self, path):
        """Switch to an existing project folder (or its project.json)."""
        if not isinstance(path, str) or not path.strip():
            raise WorkspaceError("give the project's folder")
        path = os.path.abspath(os.path.expanduser(path.strip()))
        if os.path.basename(path) == "project.json":
            path = os.path.dirname(path)
        if not os.path.isfile(os.path.join(path, "project.json")):
            raise WorkspaceError(f"no project.json in {path}")
        try:
            proj.load(os.path.join(path, "project.json"))
        except (OSError, ValueError, KeyError, TypeError) as e:
            raise WorkspaceError(f"can't open {path}: {e}") from None
        self.current = path
        self._remember(path)
        return path

    def create(self, name, data=None):
        """Make a project folder in the projects folder and switch to it.
        data is the project to save there (a starter project if None)."""
        if not isinstance(name, str) or not name.strip():
            raise WorkspaceError("give the new project a name")
        name = name.strip()[:60]
        path = os.path.join(self.root, slug(name))
        if os.path.exists(path):
            raise WorkspaceError(f"there's already a folder called {os.path.basename(path)} "
                                 f"in {self.root}")
        p = proj.default_project(name) if data is None else dict(data, name=name)
        try:
            proj.validate(proj.upgrade(p))
        except (ValueError, KeyError, TypeError) as e:
            raise WorkspaceError(f"not saved: {e}") from None
        os.makedirs(path)
        proj.save(p, os.path.join(path, "project.json"))
        self.current = path
        self._remember(path)
        return path


MAX_LISTED = 500


def browse(path=None, start=None):
    """The folders inside `path` (default: `start`), for the Open window.

    Returns {"path", "parent", "home", "project" (the folder's own project
    name, or None), "folders": [{"name", "path", "project"}], "more"}.
    Hidden folders (starting with a dot) are left out.
    """
    path = os.path.abspath(os.path.expanduser(path or start or "~"))
    if not os.path.isdir(path):
        raise WorkspaceError(f"there's no folder {path}")
    try:
        names = sorted(os.listdir(path), key=str.lower)
    except OSError as e:
        raise WorkspaceError(f"can't look inside {path}: {e.strerror or e}") from None
    folders = []
    for name in names:
        full = os.path.join(path, name)
        if name.startswith(".") or not os.path.isdir(full):
            continue
        info = _summary(full)
        folders.append({"name": name, "path": full, "project": info["name"] if info else None})
    own = _summary(path)
    parent = os.path.dirname(path)
    return {"path": path, "parent": parent if parent != path else None,
            "home": os.path.expanduser("~"), "project": own["name"] if own else None,
            "folders": folders[:MAX_LISTED], "more": max(0, len(folders) - MAX_LISTED)}
