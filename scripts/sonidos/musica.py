"""Las dos piezas de fondo, compuestas para estos juegos.

  python3 musica.py carpeta
"""
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from midi import *

CHORDS = {"Dm": "D3 A3 D4 F4", "C": "C3 G3 C4 E4", "F": "F3 A3 C4 F4", "Am": "A2 E3 A3 C4", "G": "G2 D3 G3 B3", "Em": "E3 B3 E4 G4", "D5": "D3 A3 D4 A4"}
CHORDS = {k: [pitch(n) for n in v.split()] for k, v in CHORDS.items()}


def fade(a, i, o):
    """Entra y sale suave: entre una pieza y la otra hay un respiro."""
    n, m = int(i * SR), int(o * SR)
    a[:n] *= np.linspace(0, 1, n)[:, None]
    a[-m:] *= np.linspace(1, 0, m)[:, None] ** 1.5
    return a


def campana():
    """La campaña: marcha en re dórico, con tambores, laúd, flauta dulce y cornos."""
    s = Song(96, seed=7)
    s.track("laud", LAUD, 96, 44); s.track("dulce", DULCEMELE, 98, 84); s.track("flauta", FLAUTA_DULCE, 84, 70, 80); s.track("fidula", FIDULA, 90, 40, 80)
    s.track("cuerdas", CUERDAS, 102, 64, 90); s.track("coro", CORO, 82, 64, 100); s.track("corno", CORNO, 84, 52, 90); s.track("cello", CELLO, 82, 76, 70)
    s.track("bajo", CONTRABAJO, 96, 64, 50); s.track("bombo", TAIKO, 112, 60, 80); s.track("timbal", TIMBAL, 108, 70, 90); s.drums(vol=100)

    A = "Dm Dm C Dm F C Am Dm".split()
    B = "Dm G Dm C F G Am Dm".split()
    C = "Dm C F C Dm C Am D5".split()
    mA = tune("D5:1 A4:.5 D5:.5 E5:1 F5:1  E5:.5 D5:.5 C5:.5 D5:.5 A4:2  C5:1 G4:.5 C5:.5 D5:1 E5:1  F5:.5 E5:.5 D5:.5 E5:.5 D5:2 "
              "F5:1 A5:1 G5:.5 F5:.5 E5:.5 F5:.5  G5:1.5 F5:.5 E5:1 C5:1  E5:.5 F5:.5 E5:.5 D5:.5 C5:1 B4:.5 C5:.5  D5:3 r:1")
    # Segunda voz, por debajo
    hA = tune("A4:2 C5:1 D5:1  C5:1 A4:1 F4:2  G4:2 G4:1 C5:1  D5:1 A4:1 A4:2  C5:1 F5:1 E5:1 C5:1  E5:1.5 D5:.5 C5:1 G4:1  C5:1 C5:.5 B4:.5 A4:1 G4:1  A4:3 r:1")
    mB = tune("A4:2 D4:1 E4:1  G4:1.5 F4:.5 D4:2  F4:1 E4:.5 D4:.5 A4:2  G4:1 E4:1 C4:2  A4:2 C5:1 A4:1  B4:1.5 A4:.5 G4:2  A4:1 G4:.5 F4:.5 E4:1 C4:1  D4:4")
    mC = tune("D4 A4 D5 E5 F5 E5 D5 A4  C4 G4 C5 D5 E5 D5 C5 G4  F4 A4 C5 F5 A5 G5 F5 C5  E5 D5 C5 G4 C5 D5 E5 G5 "
              "F5 E5 D5 A4 D5 E5 F5 A5  G5 F5 E5 C5 E5 D5 C5 G4  A4 C5 E5 C5 B4 C5 D5 E5  D5:3 A4:1 D5:4")
    mC = [(p, d / 2) for p, d in mC]

    def plucked(at, prog, vel, name="laud"):
        for i, c in enumerate(prog):
            n, t = CHORDS[c], at + i * 4
            for k, (j, d) in enumerate([(0, 1), (2, .5), (3, .5), (1, .5), (2, .5), (3, .5), (2, .5)]):
                s.note(name, n[j], t + [0, 1, 1.5, 2, 2.5, 3, 3.5][k], d * 1.6, vel + (10 if k == 0 else 0))

    def pads(at, prog, vel, *names):
        for i, c in enumerate(prog):
            for name in names:
                for p in CHORDS[c][1:]:
                    s.note(name, p + (12 if name == "coro" else 0), at + i * 4, 4.05, vel, 0.03)

    def bass(at, prog, vel):
        for i, c in enumerate(prog):
            r = CHORDS[c][0]
            r -= 12 if r > pitch("E2") + 8 else 0
            s.note("bajo", r, at + i * 4, 2.4, vel + 6); s.note("bajo", r, at + i * 4 + 2.5, .5, vel - 10); s.note("bajo", r + 7, at + i * 4 + 3, 1, vel - 4)

    LOW, MID = pitch("D2"), pitch("A2")

    def beat(at, bars, power):
        """power 1: apenas un tambor; 2: marcha; 3: batalla."""
        for b in range(bars):
            t = at + b * 4
            for x, p, v in [(0, LOW, 84), (1.5, MID, 50), (2, LOW, 66), (3, MID, 58), (3.5, MID, 48)]:
                s.note("bombo", p, t + x, .5, v - 16 + power * 9)
            if power > 1:
                for k in range(8):
                    s.note("perc", 54, t + k / 2, .2, 58 if k % 4 == 2 else 30)  # pandereta
            if power > 2:
                s.note("timbal", pitch("D2"), t, 1, 78); s.note("timbal", pitch("A2") - 12, t + 2, 1, 62)
                if b % 4 == 3:
                    for k in range(8): s.note("bombo", MID, t + 2 + k / 4, .25, 48 + k * 6)

    t = 0
    s.note("cuerdas", pitch("D3"), 0, 16, 56); s.note("cuerdas", pitch("A3"), 0, 16, 50); s.note("bajo", pitch("D2"), 0, 16, 54)
    beat(0, 4, 1); plucked(8, ["D5", "D5"], 62)
    t = 16
    beat(t, 8, 1); plucked(t, A, 66); bass(t, A, 62); s.line("flauta", mA, t, 82, accent=2)
    t += 32
    beat(t, 8, 2); plucked(t, A, 70); bass(t, A, 70); pads(t, A, 50, "cuerdas"); s.line("flauta", mA, t, 86, accent=2); s.line("fidula", hA, t, 66)
    t += 32
    beat(t, 8, 3); plucked(t, B, 64, "dulce"); bass(t, B, 80); pads(t, B, 58, "cuerdas", "coro"); s.line("corno", mB, t, 90); s.line("cello", mB, t, 80, -12)
    t += 32
    beat(t, 8, 1); bass(t, C, 56); pads(t, C, 38, "cuerdas"); s.line("laud", mC, t, 84, accent=2); s.line("dulce", mC, t, 40)
    t += 32
    beat(t, 8, 2); plucked(t, A, 70); bass(t, A, 72); pads(t, A, 54, "cuerdas"); s.line("flauta", mA, t, 88, accent=2); s.line("fidula", mA, t, 64, -12); s.line("dulce", hA, t, 56)
    t += 32
    beat(t, 8, 3); plucked(t, B, 70); bass(t, B, 84); pads(t, B, 64, "cuerdas", "coro"); s.line("corno", mB, t, 96); s.line("flauta", mB, t, 78, 12); s.line("cello", mB, t, 84, -12)
    t += 32
    beat(t, 4, 1); plucked(t, ["Dm", "C", "Am", "D5"], 60); pads(t, ["Dm", "C", "Am"], 46, "cuerdas"); bass(t, ["Dm", "C", "Am"], 58)
    s.line("flauta", tune("F5:1 E5:.5 D5:.5 A4:2  E5:1 D5:.5 C5:.5 G4:2  C5:1 B4:.5 C5:.5 E5:1 C5:1  D5:6"), t, 74)
    for p in ("D3", "A3", "D4"): s.note("cuerdas", pitch(p), t + 12, 6, 46)
    s.note("bombo", LOW, t + 16, 1, 70)
    return fade(s.render(), 1.5, 4)


def aldea():
    """La aldea: más tranquila, en 6/8 y en la menor, con arpa, oboe, coro y una danza en el medio."""
    s = Song(204, seed=11)  # la unidad es la corchea
    s.track("arpa", ARPA, 96, 48, 80); s.track("dulce", DULCEMELE, 104, 84); s.track("oboe", OBOE, 78, 58, 90); s.track("flauta", FLAUTA, 78, 72, 90); s.track("fidula", FIDULA, 74, 44, 80)
    s.track("cuerdas", CUERDAS, 100, 64, 90); s.track("coro", CORO, 88, 64, 105); s.track("cello", CELLO, 84, 76, 80); s.track("bajo", CONTRABAJO, 98, 64, 50); s.track("bombo", TAIKO, 104, 60, 80); s.drums(vol=96)

    A = "Am G Am Em F G Em Am".split()
    B = "F C G Am F C Em Am".split()
    C = "Am G Am Em F G Em Am".split()
    mA = tune("A4:2 B4:1 C5:2 D5:1  B4:2 G4:1 D5:3  C5:2 B4:1 A4:2 E4:1  G4:2 A4:1 B4:3  A4:2 C5:1 F5:2 E5:1  D5:2 B4:1 G4:3  G4:1 A4:1 B4:1 E4:2 G4:1  A4:5 r:1")
    mB = tune("C5:3 A4:3  G4:4 E4:1 G4:1  B4:3 D5:3  C5:3 A4:3  F5:3 E5:2 C5:1  E5:3 G4:3  B4:2 A4:1 G4:3  A4:6")
    mC = tune("E5 A4 A4 E5 D5 C5  D5 G4 G4 B4 C5 D5  E5 A4 B4 C5 D5 E5  G5 E5 D5 B4:3  A5 G5 F5 C5 D5 F5  G5 F5 E5 D5 B4 G4  E5 D5 B4 G4 A4 B4  A4:5 r:1")

    def arp(at, prog, vel, name="arpa"):
        for i, c in enumerate(prog):
            n = CHORDS[c]
            for k, j in enumerate([0, 1, 2, 3, 2, 1]):
                s.note(name, n[j] + (12 if name == "dulce" else 0), at + i * 6 + k, 2.2, vel + (9 if k in (0, 3) else 0))

    def pads(at, prog, vel, *names):
        for i, c in enumerate(prog):
            for name in names:
                for p in CHORDS[c][1:]:
                    s.note(name, p + (12 if name == "coro" else 0), at + i * 6, 6.1, vel, 0.03)

    def bass(at, prog, vel, dance=False):
        for i, c in enumerate(prog):
            r = CHORDS[c][0]
            r -= 12 if r > pitch("E2") + 8 else 0
            for x, p, d in ([(0, r, 2), (3, r + 7, 2)] if dance else [(0, r, 5.5)]):
                s.note("bajo", p, at + i * 6 + x, d, vel)

    def beat(at, bars, power):
        for b in range(bars):
            t = at + b * 6
            for x, p, v in [(0, "D2", 66), (2, "A2", 38), (3, "D2", 52), (5, "A2", 42)]:
                s.note("bombo", pitch(p), t + x, .5, v - 10 + power * 8)
            if power > 1:
                for k in range(6): s.note("perc", 54, t + k, .2, 60 if k == 3 else 42 if k == 0 else 26)

    t = 0
    arp(t, ["Am", "G", "Am", "Em"], 60); s.note("cuerdas", pitch("A3"), 0, 24, 44); s.note("cuerdas", pitch("E4"), 0, 24, 40)
    t = 24
    arp(t, A, 64); bass(t, A, 54); s.line("flauta", mA, t, 78, accent=3)
    t += 48
    arp(t, A, 66); bass(t, A, 60); pads(t, A, 46, "cuerdas"); beat(t, 8, 1); s.line("oboe", mA, t, 78, accent=3); s.line("cello", mA, t, 58, -12)
    t += 48
    arp(t, B, 64); bass(t, B, 64); pads(t, B, 54, "coro", "cuerdas"); beat(t, 8, 1); s.line("cello", mB, t, 88, -12)
    for k in range(2):
        t += 48
        arp(t, C, 62, "dulce"); arp(t, C, 54); bass(t, C, 72, True); beat(t, 8, 2); s.line("fidula", mC, t, 80, accent=3)
        if k: s.line("flauta", mC, t, 74, 12, accent=3); pads(t, C, 48, "cuerdas")
    t += 48
    arp(t, B, 66); bass(t, B, 72); pads(t, B, 62, "coro", "cuerdas"); beat(t, 8, 2); s.line("oboe", mB, t, 82); s.line("flauta", mB, t, 66, 12); s.line("cello", mB, t, 84, -12)
    t += 48
    arp(t, A, 62); bass(t, A, 54); pads(t, A, 38, "cuerdas"); s.line("flauta", mA, t, 74, accent=3); s.line("oboe", mA, t, 56, -12)
    t += 48
    arp(t, ["F", "G", "Em"], 54); pads(t, ["F", "G", "Em"], 40, "coro"); s.line("flauta", tune("C5:3 A4:3 B4:3 G4:3 G4:2 A4:1 B4:3 A4:9"), t, 66)
    for i, p in enumerate(("A2", "E3", "A3", "C4", "E4", "A4")): s.note("arpa", pitch(p), t + 18 + i * .5, 8, 62)
    for p in ("A3", "E4"): s.note("cuerdas", pitch(p), t + 18, 9, 40)
    return fade(s.render(), 1, 4)


def make(f, title, out):
    save(f(), f"{out}/{f.__name__}.mp3", 112, title, lufs=-25)


if __name__ == "__main__":
    out = sys.argv[1]
    # Bajita, para que quede de fondo y los efectos se oigan por encima.
    with ProcessPoolExecutor(2) as ex:
        for f, title in ((campana, "La campaña"), (aldea, "La aldea")):
            ex.submit(make, f, title, out)
