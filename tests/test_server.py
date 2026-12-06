import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server

class T(unittest.TestCase):
    def test_100_reviews(self):
        rows = server.sample()
        self.assertEqual(len(rows), 100)
        self.assertEqual(len({r["id"] for r in rows}), 100)
        for r in rows:
            self.assertTrue(set(r["gold_themes"].split("|")) <= set(server.THEMES))

    def test_output_is_validated(self):
        out = server.clean("analyze", [{"id": "a", "review": "ok"}],
                           [{"id": "a", "sentiment": "ANGRY", "themes": ["Fake", "Location"]}, {"id": "zz"}])
        self.assertEqual(out[0]["themes"], ["Location"])
        self.assertEqual(out[0]["sentiment"], "unknown")
        self.assertEqual(len(out), 1)

    def test_json_fences(self):
        self.assertEqual(server.parse_json('```json\n[{"id":"1"}]\n```'), [{"id": "1"}])

if __name__ == "__main__":
    unittest.main()
