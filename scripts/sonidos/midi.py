"""Lo mínimo para escribir un MIDI y hacerlo sonar con FluidSynth."""
import os, random, re, struct, subprocess, tempfile, wave
import numpy as np

SR = 44100
SF2 = os.environ.get("SF2", "/usr/share/sounds/sf2/FluidR3_GM.sf2")
STEPS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}

# Instrumentos General MIDI
LAUD, DULCEMELE, ARPA = 24, 15, 46
FLAUTA_DULCE, FLAUTA, OBOE, FIDULA = 74, 73, 68, 110
CUERDAS, CORO, CELLO, CONTRABAJO, CORNO, TROMPETA, TROMBON = 48, 52, 42, 43, 60, 56, 57
TIMBAL, TAIKO, CAMPANAS, ORGANO = 47, 116, 14, 20


def pitch(n):
    """"F#4" -> 66"""
    p = STEPS[n[0]]
    for c in n[1:]:
        if c == "#": p += 1
        elif c == "b": p -= 1
    return p + 12 * (int(n[-1]) + 1)


def tune(text):
    """"D5:1 r:.5 E5:2" -> [(nota o None, largo)]"""
    out = []
    for w in text.split():
        n, _, d = w.partition(":")
        out.append((None if n == "r" else pitch(n), float(d or 1)))
    return out


class Song:
    """El tiempo se cuenta en unidades: una dura 60/upm segundos."""

    def __init__(self, upm, seed=1):
        self.upm, self.events, self.rng, self.free, self.ch = upm, [], random.Random(seed), [c for c in range(16) if c != 9], {}

    def track(self, name, program, vol=100, pan=64, reverb=60):
        c = self.ch[name] = self.free.pop(0)
        self.events += [(0, 0, bytes([0xC0 | c, program]))] + [(0, 0, bytes([0xB0 | c, k, v])) for k, v in ((7, vol), (10, pan), (91, reverb), (93, 10))]

    def drums(self, name="perc", vol=100, reverb=60):
        self.ch[name] = 9
        self.events += [(0, 0, bytes([0xB9, k, v])) for k, v in ((7, vol), (91, reverb))]

    def note(self, name, p, at, dur, vel, loose=0.012):
        c = self.ch[name]
        k = self.upm / 60
        t = max(0, at + self.rng.gauss(0, loose) * k)
        v = int(min(127, max(1, vel + self.rng.gauss(0, 4))))
        self.events += [(t, 2, bytes([0x90 | c, p, v])), (t + dur, 1, bytes([0x80 | c, p, 0]))]

    def line(self, name, notes, at, vel, up=0, legato=0.96, accent=None):
        for p, d in notes:
            if p is not None:
                self.note(name, p + up, at, d * legato, vel + (8 if accent and abs(at % accent) < 1e-6 else 0))
            at += d
        return at

    def render(self, gain=0.5, tail=3.0):
        tpq = 960
        data, last = bytearray(b"\x00\xff\x51\x03" + struct.pack(">I", round(60e6 / self.upm))[1:]), 0
        for t, _, msg in sorted(self.events, key=lambda e: (e[0], e[1])):
            tick = round(t * tpq)
            d, last = tick - last, tick
            var = [d & 127]
            while d := d >> 7:
                var.append(d & 127 | 128)
            data += bytes(reversed(var)) + msg
        data += b"\x00\xff\x2f\x00"
        with tempfile.TemporaryDirectory() as tmp:
            mid, wav = tmp + "/a.mid", tmp + "/a.wav"
            with open(mid, "wb") as f:
                f.write(b"MThd" + struct.pack(">IHHH", 6, 0, 1, tpq) + b"MTrk" + struct.pack(">I", len(data)) + data)
            subprocess.run(["fluidsynth", "-ni", "-q", "-g", str(gain), "-r", str(SR), "-o", "synth.reverb.room-size=0.75", "-o", "synth.reverb.level=0.7", "-F", wav, SF2, mid], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            with wave.open(wav) as w:
                a = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2) / 32768
        end = int((max(e[0] for e in self.events) * 60 / self.upm + tail) * SR)
        return np.pad(a, ((0, max(0, end - len(a))), (0, 0)))[:end]


RAW = ["-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-"]


def loudness(a):
    """Volumen percibido (LUFS), medido por ffmpeg."""
    r = subprocess.run(["ffmpeg", "-hide_banner", *RAW, "-af", "ebur128=framelog=quiet", "-f", "null", "-"], input=a.astype("<f4").tobytes(), capture_output=True)
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr.decode())[-1])


def save(a, path, kbps, title, mono=False, lufs=None):
    """Guarda en mp3. El título deja una cabecera ID3: por ella el host lo sirve como audio/mpeg."""
    if a.ndim == 1:
        a = np.stack([a, a], 1)
    if lufs is not None:
        a = a * 10 ** ((lufs - loudness(a)) / 20)
    raw = (a * min(1, 0.9 / np.abs(a).max())).astype("<f4").tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", *RAW, "-ac", "1" if mono else "2",
                    "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-id3v2_version", "3", "-metadata", "title=" + title, "-metadata", "artist=BoardGames", path], input=raw, check=True)
