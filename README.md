# Juego de guerra 2 para BoardGames

La versión ampliada del [juego de guerra](https://github.com/calli97/boardgame-JDG),
para [Boardgames-host](https://github.com/calli97/Boardgames-host). Se instala
desde el panel del admin con `calli97/boardgame-JDG2` y convive con el primero.

## Reglas (tal como están implementadas)

- **Jugadores:** 2 a 6. Gana quien cumple su objetivo secreto u ocupa 45 países.
- **Mapa:** 72 países en 7 continentes, con los límites del tablero
  (`src/logic/map.ts`). Las líneas punteadas son puentes. Dan la vuelta al
  mundo Alaska con Chukchi y Kamchatka, California con Tonga y Chile con
  Australia.
- **Preparación:** se reparten los países con 1 ejército; empieza el dado más
  alto. Cada uno pone 8 ejércitos y después 4.
- **Situación:** antes de cada vuelta se da vuelta una tarjeta: combate
  clásico, nieve, viento a favor, crisis, refuerzos extras, fronteras abiertas,
  fronteras cerradas o descanso de un color.
- **Incorporación:** desde la segunda vuelta, después de la tarjeta de situación
  incorporan todos, uno por uno, empezando por quien abre.
- **Turno:** cuando ya incorporaron todos, cada uno ataca, reagrupa y levanta
  tarjeta.
- **Reagrupar:** de cada país salen, como mucho, los ejércitos que tenía al
  empezar a reagrupar menos uno. Los que llegan no se mueven otra vez ni
  liberan al que tiene que quedar. Los misiles que llegan tampoco siguen.
- **Dados:** hasta 3 por lado, 4 con nieve o viento. Nunca hay más dados que
  los que permiten los ejércitos en juego. El empate es del defensor.
- **Misiles:** cada uno cuesta 6 ejércitos, llega hasta 3 fronteras y destruye
  3, 2 o 1 según cuántas fronteras cruza. Al país atacado siempre le queda 1
  ejército como mínimo: con 3 ejércitos y un misil de 3, pierde 2. Si ya tiene
  1 solo, no se le puede tirar.
- **Bloqueos, tarjetas de continente, canjes y pactos:** según el reglamento.

### Lo que el reglamento deja abierto

- **Uruguay** se une por puente con Nigeria, como en el tablero; el texto del
  manual nombra a Mauritania.
- **Condominio:** no suma para los 45 países, los objetivos, los continentes ni
  la incorporación. Quien solo tiene un condominio sigue en juego.
- **Pactos amplios** (por continente o mundiales): no caen porque un tercero
  tome un país, sino cuando una de las partes se queda sin países ahí. Los
  pactos entre dos países sí caen.
- **Pactos:** se proponen y se rompen en el turno propio y se responden en
  cualquier momento. La propuesta vence al volver el turno de quien la hizo.
- **Ataque de a dos:** una tirada cada uno. Si el aliado no tiene ejércitos
  para pasar, no comparte el país.
- **Tarjetas:** se levantan solas. Con 5 de país sin canjear no se levanta otra.
- **Incorporación:** al menos 4 ejércitos. En el manual cada uno incorpora al
  empezar su turno; acá lo hacen todos antes del primer ataque.
- **Objetivos:** hay 19, los que lista el manual, aunque dice traer 20. De a 2
  o 3 se juega solo con los 11 de ocupación, y de a 3 se piden 10 países más.
- **Símbolos:** el reglamento no dice cuál lleva cada país; están repartidos
  parejo.
- **"Vale todo" o "Fair play":** se acuerda en la mesa, el juego no lo controla.

### Opciones de la sala

| Opción | Por defecto |
|---|---|
| Pactos especiales (zona internacional, ataque de a dos y condominios) | sí |

Cada jugador ve solo sus tarjetas y su objetivo; de los demás, cuántas tienen.

## En la mesa

Lo que en el tablero se hace con la mano, lo hace cada jugador, y todos lo ven:

- **Dados:** nadie tira solo. En un ataque, el atacante y el defensor tocan
  "Tirar los dados", en cualquier orden;
  también tiran todos para ver quién empieza y en una crisis. Cada
  uno tira solo los suyos. Si alguien tarda, a los 10 segundos al admin de la
  sala, y a nadie más, le aparece "Tirar por…"; queda anotado en las últimas
  jugadas. Lo controla el servidor.
- **Alguien se desconectó y no vuelve:** el admin puede sacarlo desde la barra
  de arriba del juego. Sus países quedan en el mapa con sus ejércitos: no
  atacan ni reciben más, pero se defienden y se pueden conquistar (sus dados se
  tiran solos). Sus tarjetas vuelven al mazo y sus pactos se caen. Quien tenía que destruirlo pasa
  a tener que ocupar 45 países. Si queda uno solo en juego, gana. No se puede
  deshacer.
- **Colocar:** cada ejército cae en el mapa al tocar el país, a la vista de
  todos. Se puede sacar hasta tocar "Listo".
- **Situación:** quien abre la vuelta da vuelta la tarjeta. Después queda un
  cartel chico arriba del mapa; al tocarlo explica qué cambia.

Tirar por otro y sacar a un jugador necesitan un host 0.4.3 o más nuevo; en uno
anterior el juego anda igual, sin esos botones.

## Animaciones

Hay carteles grandes cuando empieza un turno o una etapa y cuando alguien ataca
(quién a quién, y los dos países). Repetir el mismo ataque va directo a los
dados. Qué se anima sale de los sucesos de la última jugada y de comparar el
estado anterior con el nuevo (`src/client/effects.ts`). El botón "Animar", al
lado del mapa, las apaga; los dados se tiran igual. Se anima aunque el sistema pida
"reducir movimiento", porque un escritorio remoto lo pide solo (`animated.ts`).

Cada paso empieza cuando el navegador está dibujando la ventana (`drawing.ts`).
Si otra ventana la tapa, espera y se ve al volver. Si la partida avanzó más de
tres jugadas mientras tanto, va directo a las últimas.

El mapa imita una carta antigua: papel viejo, montañas dibujadas y líneas de mar
alrededor de las costas. Cada continente tiene su costa de un color, con guiones,
y su nombre con el bono al lado; donde dos se tocan por tierra, la línea alterna
los dos colores. Lo genera `scripts/mapa/mapa.py` a partir de `datos.py`, donde
cada letra es un país. Los tests controlan que solo se toquen los que limitan.

```bash
pip install numpy scipy pillow
python3 scripts/mapa/mapa.py
```

## Pantalla

El mapa se ve siempre entero, sin barras para desplazarlo: se achica o se
agranda con el ancho que hay, y el juego le pide al host un marco de su alto.
El botón "Pantalla" lo pone a pantalla completa (Esc o "Salir" para volver).
Aparece si el navegador y el host lo permiten: el host tiene que poner
`allow="fullscreen"` en el iframe, y en iPhone no existe.

## Sonido

Al lado del mapa, la música y los efectos tienen cada uno un botón para
apagarlos y una barra de volumen. Todo arranca con el primer toque, porque el
navegador no deja sonar nada antes. Al recargar vuelven prendidos y al máximo: el
juego corre sin acceso al almacenamiento del navegador. Con las animaciones
apagadas solo suenan la música y las tropas que se colocan.

Qué suena en cada paso está en `src/client/sound/cues.ts`. Las dos piezas de
música y los efectos son originales y se generan con los scripts de
`scripts/sonidos/`. Los instrumentos salen de FluidR3 GM, de Frank
Wen (licencia MIT).

```bash
sudo apt install fluidsynth fluid-soundfont-gm ffmpeg && pip install numpy
python3 scripts/sonidos/musica.py src/client/sound/musica
python3 scripts/sonidos/efectos.py src/client/sound/efectos
```

## Desarrollo

```bash
npm install
npm run dev      # host de prueba: cambiá de jugador arriba
npm test
npm run build    # dist/ + chequeo de logic.js
```

Publicar: subir `version` en `boardgame.json` y `package.json` y pushear el tag
`vX.Y.Z`; la Action arma el zip y crea el release.
