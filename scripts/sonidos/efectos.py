"""Los efectos: dados, espadas, pasos y explosiones se calculan acá; cuernos,
tambores y campanas salen de los mismos instrumentos que la música.

  python3 efectos.py carpeta
"""
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from midi import *

rng = np.random.default_rng(3)


def T(sec): return np.arange(int(sec * SR)) / SR
def noise(sec): return rng.normal(0, 1, int(sec * SR))


def band(x, lo, hi, soft=0.3):
    """Deja pasar de lo a hi (Hz), con bordes suaves."""
    f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-6
    g = 1 / (1 + (lo / f) ** (2 / soft)) / (1 + (f / hi) ** (2 / soft))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


def modes(sec, parts):
    """Golpe de un objeto: suma de (frecuencia, volumen, caída en segundos)."""
    t = T(sec)
    return sum(a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * np.exp(-t / d) for f, a, d in parts)


def mix(sec, *parts):
    """Suma (cuándo, sonido, volumen)."""
    out = np.zeros(int(sec * SR))
    for at, x, g in parts:
        i = int(at * SR)
        x = x[: max(0, len(out) - i)]
        out[i : i + len(x)] += x * g
    return out


def room(x, sec=0.5, wet=0.2, tail=None):
    """Reverberación corta, para que no suene pegado al oído."""
    n = len(x) + int((tail if tail is not None else sec) * SR)
    t = T(sec)
    ir = band(rng.normal(0, 1, len(t)) * np.exp(-t * 6.9 / sec), 200, 5000)
    ir /= np.sqrt((ir**2).sum())
    size = 1 << int(np.ceil(np.log2(n + len(ir))))
    return np.pad(x, (0, n - len(x))) + wet * np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[:n]


def play(upm, *tracks, tail=1.2, drums=()):
    """Toca (instrumento, volumen, notas, fuerza[, desde]) y lo deja en un canal."""
    s = Song(upm, seed=5)
    for i, (prog, vol, notes, vel, *at) in enumerate(tracks):
        s.track(i, prog, vol, 64, 90)
        s.line(i, tune(notes), at[0] if at else 0, vel)
    if drums:
        s.drums(vol=120, reverb=80)
        for at, p, vel in drums: s.note("perc", p, at, .3, vel, 0.004)
    return s.render(0.9, tail).mean(1)


# --- Golpes sueltos -------------------------------------------------------

def click(f, hard=1.0):
    """Dado de hueso contra madera o contra otro dado."""
    n = band(noise(0.012), 1500, 9000) * np.exp(-T(0.012) / 0.002)
    return mix(0.12, (0, modes(0.12, [(f, 1, .012), (f * 1.52, .6, .008), (f * 2.31, .35, .005), (f * 0.19, .5, .02)]), 1), (0, n, .5 * hard))


def thump(f=90, sec=0.3):
    """Golpe grave: algo pesado que cae."""
    t = T(sec)
    return np.sin(2 * np.pi * (f * t + f * 0.05 * (1 - np.exp(-t / 0.02)))) * np.exp(-t / (sec / 4)) + 0.25 * band(noise(sec), 100, 900) * np.exp(-t / 0.025)


def clang(f, sec=0.9):
    """Metal contra metal: parciales que no son armónicos y un chasquido."""
    p = [(f * r * rng.uniform(.99, 1.01), a, sec * d) for r, a, d in [(1, .6, .22), (1.47, .8, .2), (2.09, 1, .17), (2.56, .7, .15), (3.39, .8, .11), (4.08, .5, .09), (5.24, .5, .06), (6.7, .3, .04)]]
    t = T(sec)
    return modes(sec, p) + 1.6 * band(noise(sec), 2500, 12000) * np.exp(-t / 0.018)


def scrape(sec, lo, hi):
    t = T(sec)
    return band(noise(sec), lo, hi) * np.sin(np.pi * t / sec) ** 2


def step_sound(k=0):
    t = T(0.16)
    crunch = band(noise(0.16), 500, 3800) * np.exp(-t / 0.028) * (1 + 0.6 * np.sin(2 * np.pi * 67 * t + k))
    return mix(0.2, (0, thump(75 + 8 * k, 0.16), .8), (0.012, crunch, .32))


def swell(sec, up):
    """Sube hasta `up` y se apaga."""
    t = T(sec)
    return np.where(t < up, (t / up) ** 2, np.exp(-(t - up) / ((sec - up) / 3.5)))


# --- Efectos --------------------------------------------------------------

def vaso():
    """Los dados sacudidos adentro del vaso (lo que dura la mano: medio segundo)."""
    hits = [(at + rng.uniform(0, .05), click(rng.uniform(900, 1700)), rng.uniform(.35, 1)) for at in np.arange(0.02, 0.42, 0.024)]
    return room(band(mix(0.55, *hits), 150, 5200), .15, .35)


def dado(k):
    """Un dado que cae en la mesa, rebota cada vez menos y queda quieto."""
    at, gap, parts, g = 0.0, 0.17 - k * 0.012, [], 1.0
    while gap > 0.018:
        parts += [(at, click(rng.uniform(1300, 1900) - 120 * k), g), (at, thump(190, 0.08), .35 * g)]
        at, gap, g = at + gap, gap * 0.7, g * 0.78
    return room(mix(0.75, *parts), .25, .25)


def espadas(k):
    f = [820, 960, 700][k]
    return room(mix(0.9, (0, clang(f), 1), (0.012, clang(f * 1.27, .7), .6), (0.05, scrape(.3, 3000, 9000), .5)), .5, .25)


def conquista():
    """Ganó el país: toque corto de trompetas y tambor."""
    return play(150, (TROMPETA, 100, "D4:.33 D4:.33 D4:.34 A4:1.6", 100), (TROMPETA, 84, "r:1 D4:1.6", 92), (CORNO, 105, "A3:.33 A3:.33 A3:.34 F#4:1.6", 100), (TROMBON, 90, "D3:1 D3:1.6", 96), (TIMBAL, 120, "D3:.33 D3:.33 D3:.34 D2:1.5", 105))


def rechazo():
    """El ataque no pasó: escudo y golpe sordo."""
    return room(mix(0.7, (0, clang(310, .5), .45), (0, thump(120, .3), 1), (0.16, thump(80, .35), .8)), .5, .25)


def ataque():
    """Cuerno de guerra y tambores, para el cartel de quién ataca a quién."""
    return play(120, (CORNO, 120, "D3:.8 A3:2.6", 112), (TROMBON, 104, "D3:.8 A2:2.6", 104), (CORNO, 100, "r:.8 D3:2.6", 104),
                (TAIKO, 127, "D2:.5 D2:.25 D2:.25 D2:1 D2:.5 D2:.25 D2:.25 D2:1", 118), tail=1)


def colocacion():
    """Empieza a poner tropas: redoble y llamada de trompeta."""
    roll = [(k * .125, 38, 46 + k * 4 + (22 if k % 4 == 0 else 0)) for k in range(12)] + [(1.5, 38, 118), (2.5, 38, 96), (3, 38, 118)]
    return play(144, (TROMPETA, 108, "r:1.5 A4:.33 A4:.33 A4:.34 D5:.5 A4:.5 D5:1.2", 96), (CORNO, 96, "r:1.5 F4:1 A4:.5 F4:.5 A4:1.2", 90), (TAIKO, 118, "D2:1.5 D2:1 D2:1 D2:1", 104), drums=roll, tail=1)


def turno():
    """Empieza el turno de otro: dos tambores."""
    return play(120, (TAIKO, 120, "D2:.5 A2:1", 92), (ARPA, 100, "D4:.25 A4:1", 80), tail=.8)


def mi_turno():
    """Te toca: campanas y laúd, distinto de todo lo demás."""
    return play(150, (CAMPANAS, 104, "D5:.5 A5:2", 92), (LAUD, 127, "D4:.25 A4:.25 D5:.25 F#5:1.5", 108), (TAIKO, 112, "D2:.5 D2:1", 94), tail=1)


def etapa():
    return play(120, (LAUD, 127, "A3:.25 D4:1", 92), (TAIKO, 105, "A2:1", 70), tail=.6)


def vuelta():
    """Vuelta nueva: redoble de timbales que crece."""
    s = Song(120, seed=5)
    s.track("t", TIMBAL, 120, 64, 90); s.track("c", CAMPANAS, 90, 64, 100)
    for k in range(20): s.note("t", pitch("D2"), k * .08, .1, 42 + k * 3.6)
    s.note("t", pitch("D2"), 1.65, 1.5, 122); s.note("c", pitch("D4"), 1.65, 2, 100)
    return s.render(0.9, 1).mean(1)


def eliminado():
    """Queda afuera: campana de duelo y coro grave."""
    return play(100, (CAMPANAS, 120, "D3:1.6 D3:2", 112), (CORO, 112, "D4:1.6 C#4:2", 92), (CORO, 104, "F3:1.6 E3:2", 92), (TROMBON, 88, "D3:1.6 A2:2", 84), (TAIKO, 118, "D2:1.6 D2:2", 104), tail=1)


def pacto():
    return play(140, (LAUD, 127, "D4:.5 F#4:.5 A4:.5 D5:1.5", 102), (FLAUTA_DULCE, 104, "r:.5 A4:.5 D5:.5 F#5:1.5", 92), (CUERDAS, 108, "D4:3", 84), tail=.9)


def pacto_roto():
    s = play(140, (CUERDAS, 118, "D4:.7 C#4:2", 104), (CUERDAS, 112, "F4:.7 G4:2", 104), (TIMBAL, 118, "r:.7 A2:1.6", 112), tail=.7)
    return mix(len(s) / SR, (0, s, 1), (0.28, clang(520, .8), .07))


def misil():
    """Sale con un silbido que baja (1,15 s, lo que tarda en llegar)."""
    t = T(1.2)
    f = 1500 - 900 * (t / 1.2) ** 2
    whistle = np.sin(2 * np.pi * np.cumsum(f * (1 + .006 * np.sin(2 * np.pi * 22 * t))) / SR) * np.minimum(1, t / .25) * .22
    jet = band(noise(1.2), 250, 2600) * (np.exp(-t / .22) + .35 * (t / 1.2))
    return mix(1.2, (0, jet, .5), (0, whistle, 1), (0, thump(110, .35), .9)) * np.minimum(1, (1.2 - t) / .03)


def explosion():
    t = T(1.9)
    boom = np.sin(2 * np.pi * np.cumsum(30 + 70 * np.exp(-t / .12)) / SR) * np.exp(-t / .42)
    dirt = band(noise(1.9), 40, 900) * np.exp(-t / .38)
    crack = band(noise(1.9), 800, 7000) * np.exp(-t / .06)
    debris = [(rng.uniform(.25, 1.2), click(rng.uniform(500, 1100)), rng.uniform(.03, .12)) for _ in range(18)]
    return room(np.tanh(1.6 * mix(1.9, (0, boom, 1), (0, dirt, 1.1), (0, crack, .8), *debris)), .9, .25, .3)


def paso(k): return room(step_sound(k), .12, .15)


def tropa():
    """Una ficha cae en el mapa."""
    return room(mix(0.4, (0, thump(105, .25), 1), (0, click(620), .45), (.13, thump(130, .12), .3), (.13, click(700), .16)), .25, .2)


def armar():
    """Armar un misil: dos martillazos en el yunque."""
    return room(mix(0.9, (0, clang(1150, .6), 1), (0, thump(160, .1), .8), (.24, clang(1180, .6), .75), (.24, thump(160, .1), .6)), .3, .2)


def carta():
    """Una tarjeta que se desliza y se da vuelta."""
    t = T(0.05)
    flap = band(noise(.05), 900, 7000) * np.exp(-t / .009)
    return room(mix(0.42, (0, scrape(.22, 1800, 8000), .55), (.24, flap, 1.1), (.262, flap[::-1], .3)), .12, .15)


def monedas():
    """El canje: monedas en la mesa."""
    parts = []
    for at in [0, .05, .11, .19, .24, .33, .45]:
        f = rng.uniform(2600, 4200)
        parts.append((at, modes(.45, [(f, 1, .09), (f * 1.58, .7, .06), (f * 2.3, .4, .035), (f * .52, .2, .03)]), rng.uniform(.4, 1)))
    return room(mix(0.95, *parts), .3, .2)


def viento():
    """Nieve o viento a favor: ráfaga."""
    t = T(3.0)
    out = np.zeros(len(t))
    for lo, sp, ph in [(300, .9, 0), (520, 1.3, 2), (850, 1.7, 4)]:
        out += band(noise(3.0), lo, lo * 1.7, .15) * (0.55 + .45 * np.sin(2 * np.pi * sp * t / 1.6 + ph))
    return out * swell(3.0, .9) * np.minimum(1, (3 - t) / .3)


def crisis():
    return play(110, (TROMBON, 112, "D3:.7 C#3:.7 C3:2", 104), (CORNO, 100, "F3:.7 E3:.7 Eb3:2", 98), (CUERDAS, 110, "D4:.7 C#4:.7 C4:2", 88), (TIMBAL, 118, "D2:.7 D2:.7 C2:1.5", 108), tail=.8)


def porton():
    """Fronteras cerradas: cadenas y el portón que se cierra."""
    chain = [(at, clang(rng.uniform(1500, 2300), .16), rng.uniform(.08, .2)) for at in np.arange(0, .75, .055)]
    return room(mix(1.7, *chain, (0, scrape(.85, 90, 500), .7), (.85, thump(62, .7), 1.5), (.85, clang(210, .7), .3)), .9, .3, .3)


def abiertas():
    """Fronteras abiertas: arpa que sube y corno."""
    return play(150, (ARPA, 124, "D3:.2 A3:.2 D4:.2 F#4:.2 A4:.2 D5:.2 F#5:.2 A5:2", 100), (CORNO, 108, "r:1 A3:.7 D4:2", 92), (CUERDAS, 104, "r:1 F#4:2.7", 78), tail=.9)


def descanso():
    """Descanso: una frase lenta de laúd y flauta."""
    return play(96, (LAUD, 127, "D4:.5 A4:.5 F#4:.5 A4:.5 D4:1.5", 84), (FLAUTA_DULCE, 104, "F#5:.75 E5:.25 D5:1 A4:1.5", 78), tail=.9)


def victoria():
    """Cinco segundos: fanfarria, tambores, coro y la gente que festeja."""
    f = play(132,
             (TROMPETA, 108, "D4:.33 D4:.33 D4:.34 D4:1 A4:1 F#4:.5 G4:.5 A4:1 B4:.5 C#5:.5 D5:3", 108), (TROMPETA, 96, "r:1 A3:1 F#4:1 D4:.5 E4:.5 F#4:1 G4:.5 G4:.5 A4:3", 100),
             (CORNO, 112, "A3:.33 A3:.33 A3:.34 F#3:1 D4:1 D4:1 D4:1 G3:.5 A3:.5 F#4:3", 104), (TROMBON, 104, "D3:1 D3:1 D3:1 G2:1 D3:1 G2:.5 A2:.5 D3:3", 102),
             (CORO, 112, "r:1 A4:2 B4:1 A4:1 B4:.5 C#5:.5 D5:3", 96), (CUERDAS, 108, "r:1 F#4:2 G4:1 F#4:1 G4:1 A4:3", 92),
             (TIMBAL, 122, "D2:1 D2:1 D2:1 G2:1 D2:1 G2:.5 A2:.5 D2:.25 D2:.25 D2:.5 D2:2", 114), (CAMPANAS, 96, "r:6 D5:1 A5:1 D5:1", 92), tail=1)
    n = len(f) / SR
    t = T(n)
    crowd = sum(band(noise(n), lo, lo * 1.35, .12) * (.7 + .3 * np.sin(2 * np.pi * sp * t + ph)) for lo, sp, ph in [(480, 2.1, 0), (760, 2.7, 1), (1150, 3.3, 2), (1700, 1.9, 4)])
    f, crowd = f / np.abs(f).max(), crowd / np.abs(crowd).max()
    return mix(n, (0, f, 1), (0, crowd * np.minimum(1, t / 1.8) * np.minimum(1, (n - t) / 1.4), .28))


# Nombre: (función, volumen percibido). La música está a -25.
ALL = {
    "vaso": (vaso, -20), "dado1": (lambda: dado(0), -20), "dado2": (lambda: dado(1), -20), "dado3": (lambda: dado(2), -20),
    "espadas1": (lambda: espadas(0), -18), "espadas2": (lambda: espadas(1), -18), "espadas3": (lambda: espadas(2), -18),
    "conquista": (conquista, -17), "rechazo": (rechazo, -18), "ataque": (ataque, -16), "colocacion": (colocacion, -18),
    "turno": (turno, -21), "miTurno": (mi_turno, -17), "etapa": (etapa, -22), "vuelta": (vuelta, -18), "eliminado": (eliminado, -17),
    "pacto": (pacto, -19), "pactoRoto": (pacto_roto, -18), "misil": (misil, -19), "explosion": (explosion, -15),
    "paso1": (lambda: paso(0), -23), "paso2": (lambda: paso(1), -23), "tropa": (tropa, -19), "armar": (armar, -21),
    "carta": (carta, -22), "monedas": (monedas, -21), "viento": (viento, -19), "crisis": (crisis, -18), "porton": (porton, -17),
    "abiertas": (abiertas, -19), "descanso": (descanso, -20), "victoria": (victoria, -15),
}


def make(name, out):
    global rng
    rng = np.random.default_rng(sum(map(ord, name)))
    f, lufs = ALL[name]
    a = f()
    a -= a.mean()
    a = a / np.abs(a).max()
    a = a[int(np.argmax(np.abs(a) > .004)):]  # sin silencio al principio: tiene que caer justo
    end = len(a) - int(np.argmax(np.abs(a[::-1]) > .003))
    a = a[:end]
    m = min(len(a) // 4, int(.08 * SR))
    a[-m:] *= np.linspace(1, 0, m)
    # Para medir los cortos se repiten: el medidor necesita casi medio segundo.
    long = np.tile(a, int(np.ceil(1.2 * SR / len(a))))
    a = a * 10 ** ((lufs - loudness(np.stack([long, long], 1))) / 20)
    # Los golpes tienen picos altos: se redondean en vez de bajar todo.
    a = np.where(np.abs(a) > .5, np.sign(a) * (.5 + .4 * np.tanh((np.abs(a) - .5) / .4)), a)
    save(a, f"{out}/{name}.mp3", 80, name, mono=True)
    return f"{name:11} {len(a) / SR:5.2f} s  pico {np.abs(a).max():.2f}  {loudness(np.stack([np.tile(a, len(long) // len(a))] * 2, 1)):6.1f} LUFS"


if __name__ == "__main__":
    with ProcessPoolExecutor() as ex:
        for r in ex.map(make, ALL, [sys.argv[1]] * len(ALL)): print(r)
