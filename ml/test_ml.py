import unittest
import numpy as np
from recognize import decode
from score import distance, stats
from segment import orientations


class Tests(unittest.TestCase):
    def test_blank_repeat_and_probability(self):
        a = np.array([[.3, .7], [.04, .96], [.99, .01], [.2, .8]])
        chars = decode(a, ["", "字"])
        self.assertEqual([(c["char"], c["low"], c["p"]) for c in chars],
                         [("字", False, .96), ("字", True, .8)])

    def test_cross(self):
        y, x = np.indices((240, 360))
        signal = (abs(abs(y - 120) - .58 * abs(x - 180)) < 4).astype(float)
        angles = [a for _, a, _ in orientations(signal)]
        for target in (-30, 30):
            self.assertTrue(any(abs(a - target) < 4 for a in angles))

    def test_missing_text(self):
        self.assertEqual(distance("甲\n乙", "甲乙"), 1)
        row = dict(positive=True, reference="甲乙", predicted="", detected=False, edits=2, ms=3)
        self.assertEqual(stats([row])["cer"], 1)
        self.assertEqual(stats([row])["em"], 0)
        self.assertIsNone(stats([row])["fpr"])


if __name__ == "__main__":
    unittest.main()
