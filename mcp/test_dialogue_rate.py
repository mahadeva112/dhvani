import unittest
import numpy as np
from tempfile import TemporaryDirectory
from pathlib import Path
from video import gentle_sync, speech_curve
from video import phrase_rate

class DialogueRateTests(unittest.TestCase):
    def test_lowest_fitting_rate(self):
        for duration,rate in [(99,100),(100,100),(101,100),(105,105),(110,110),(115,110),(130,110)]:
            self.assertEqual(phrase_rate(duration,100,115),rate)

    def test_caps_and_pause_only(self):
        for limit in [100,105,110]:
            self.assertEqual(phrase_rate(130,100,limit),limit)
            self.assertEqual(phrase_rate(40,60,limit),100)

    def test_separate_phrases_and_offscreen_guard(self):
        samples = np.zeros(240*1920, np.float32)
        for a,b in [(12,72),(100,165),(192,230)]:
            t = np.arange((b-a)*1920)/48000
            samples[a*1920:b*1920] = .1*np.sin(2*np.pi*250*t)
        opening = np.sin(np.arange(240)*.3)*.04+.07
        opening[62:83] = 0  # The visible speaker has stopped.
        opening[192:230] = np.nan
        speech = speech_curve(samples,240)
        gaps = [(0,12),(62,100),(168,192)]
        with TemporaryDirectory() as tmp:
            for cap in (100,105,110):
                out,_,_,rows = gentle_sync(opening,speech,samples,8,cap,Path(tmp),gaps)
                self.assertEqual(len(out),len(samples))
                self.assertEqual(len(rows),3)
                self.assertEqual(rows[0]['speedPercent'],cap)
                self.assertEqual(rows[1]['speedPercent'],100)
                self.assertEqual(rows[2]['speedPercent'],100)
                np.testing.assert_array_equal(out[192*1920:],samples[192*1920:])
                self.assertTrue(np.isfinite(out).all())

if __name__=="__main__":
    unittest.main()
