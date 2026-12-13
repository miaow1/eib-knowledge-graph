import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from forecast_scoring_separation import read_graph


class GraphInputBoundaryTest(unittest.TestCase):
    def test_forecast_prefix_does_not_parse_later_graph_files(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ("articles", "triplets"):
                (root / name).mkdir()
            article = {"ticker": "TEST", "date": "2020-12-15", "url": "synthetic"}
            edges = {"synthetic": [{"sub": "A", "rel": "linked to", "obj": "B"}]}
            (root / "articles/2020-12.json").write_text(json.dumps([article]))
            (root / "triplets/2020-12.json").write_text(json.dumps(edges))
            (root / "articles/2021-01.json").write_text("not JSON")
            (root / "triplets/2021-01.json").write_text("not JSON")

            self.assertEqual(
                read_graph(root, {"TEST"}, max_month="2020-12"),
                {"2020-12": {"TEST": {("a", "linked to", "b")}}},
            )
            with self.assertRaises(json.JSONDecodeError):
                read_graph(root, {"TEST"}, min_month="2021-01")
