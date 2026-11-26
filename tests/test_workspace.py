import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import project  # noqa: E402
import workspace  # noqa: E402


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.join(self.tmp.name, "projects")
        self.recent = os.path.join(self.tmp.name, "config", "recent.json")
        self.demo = os.path.join(self.root, "demo")
        os.makedirs(self.demo)
        project.save(project.default_project("Demo"), os.path.join(self.demo, "project.json"))
        self.w = workspace.Workspace(self.root, self.demo, self.recent)

    def tearDown(self):
        self.tmp.cleanup()

    def test_slug(self):
        self.assertEqual(workspace.slug("Castle Quest!"), "castle-quest")
        self.assertEqual(workspace.slug("???"), "project")

    def test_lists_projects_in_folder(self):
        info = self.w.listing()
        self.assertEqual(info["current"], self.demo)
        self.assertEqual([p["name"] for p in info["projects"]], ["Demo"])

    def test_create_and_switch(self):
        path = self.w.create("Castle Quest")
        self.assertEqual(path, os.path.join(self.root, "castle-quest"))
        self.assertEqual(self.w.current, path)
        self.assertEqual(project.load(os.path.join(path, "project.json"))["name"], "Castle Quest")
        with self.assertRaises(workspace.WorkspaceError):
            self.w.create("castle quest")           # same folder name

    def test_save_as_keeps_the_given_project(self):
        p = project.default_project("Demo")
        p["flags"].append("found key")
        path = self.w.create("Copy", p)
        q = project.load(os.path.join(path, "project.json"))
        self.assertEqual(q["name"], "Copy")
        self.assertIn("found key", q["flags"])
        with self.assertRaises(workspace.WorkspaceError):
            self.w.create("Broken", {"format": 5})  # not a valid project

    def test_open_elsewhere_is_remembered(self):
        other = os.path.join(self.tmp.name, "elsewhere", "game")
        os.makedirs(other)
        project.save(project.default_project("Far Away"), os.path.join(other, "project.json"))
        self.assertEqual(self.w.open(other + "/project.json"), other)
        self.assertEqual(self.w.current, other)
        again = workspace.Workspace(self.root, self.demo, self.recent)   # restart
        self.assertEqual([p["name"] for p in again.listing()["recent"]], ["Far Away"])

    def test_open_refuses_non_projects(self):
        with self.assertRaises(workspace.WorkspaceError):
            self.w.open(self.tmp.name)
        with self.assertRaises(workspace.WorkspaceError):
            self.w.open("")
        bad = os.path.join(self.tmp.name, "bad")
        os.makedirs(bad)
        with open(os.path.join(bad, "project.json"), "w") as f:
            f.write("{not json")
        with self.assertRaises(workspace.WorkspaceError):
            self.w.open(bad)
        self.assertEqual(self.w.current, self.demo)


if __name__ == "__main__":
    unittest.main()
