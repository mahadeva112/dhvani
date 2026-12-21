"""Offline, isolated audio effect pass for desktop delivery."""
import sys
from pedalboard import load_plugin
from pedalboard.io import AudioFile

def process(effect, source, destination, wet):
    with AudioFile(source) as src:
        with AudioFile(destination, 'w', src.samplerate, src.num_channels, bit_depth=24) as dst:
            first = True
            while src.tell() < src.frames:
                audio = src.read(16384)
                if not audio.shape[1]:
                    break
                out = effect(audio.copy(), src.samplerate, reset=first)
                first = False
                if out.shape != audio.shape:
                    raise ValueError('Use a zero-latency effect with the same input and output channels.')
                dst.write(out * wet + audio * (1-wet))

if __name__ == '__main__':
    process(load_plugin(sys.argv[1]), sys.argv[2], sys.argv[3], float(sys.argv[4]))
