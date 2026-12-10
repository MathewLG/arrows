# Flechas

Un puzzle tranquilo para el móvil. El tablero está lleno de flechas; cada una es un camino de una o más celdas con giros de 90°, y la punta marca hacia dónde sale. Tocas una flecha y todo su cuerpo se desliza por su propio camino hasta salir por el borde. Si algo se cruza, avanza hasta el obstáculo, rebota y vuelve a su sitio, sin castigo. Ganas cuando el tablero queda vacío.

Funciona sin conexión (es una PWA instalable en Android e iOS), no tiene anuncios ni cuentas, y guarda el progreso en el propio navegador.

> El nombre y el icono son provisionales.

## Cómo ejecutarlo

Requiere Node 22 (la versión que usa la integración continua).

```bash
npm install
npm run dev        # servidor de desarrollo
npm test           # pruebas de la lógica (Vitest)
npm run typecheck  # TypeScript estricto
npm run build      # comprobación de tipos + build de producción en dist/
npm run e2e        # build + prueba sin red con Chromium (Playwright)
npm run icons      # regenera los PNG del icono a partir de public/icon.svg
```

## Arquitectura

TypeScript estricto y Vite, sin framework de interfaz. La lógica no sabe nada del navegador, y eso es lo que permite probarla a fondo.

```
src/core/     lógica pura: modelo, colisiones, solver, generador, dificultad, PRNG
src/game/     sesión de juego (deshacer, pista), progresión, reto diario, guardado
src/render/   geometría, líneas de tiempo de animación y dibujo en <canvas>
src/ui/       la vista del tablero (toque, teclado, accesibilidad) y el sonido
src/sw.js     service worker propio; vite.config.ts le inyecta la lista de archivos
e2e/          prueba sin red: instala, corta la red y juega
```

## La idea central: generar al revés

Lo difícil de este tipo de puzzle no es dibujarlo, es garantizar que cada tablero tiene solución. Generar flechas al azar y luego comprobar si se puede resolver funciona mal: la mayoría de tableros densos tienen ciclos (A espera a B y B espera a A) y se descartan.

La solución es construir el tablero **jugando la partida hacia atrás**.

### Primero, una propiedad que lo simplifica todo

Una flecha está bloqueada si alguna celda de su camino de salida (el rayo que va de la punta al borde, más lo que recorre su cuerpo al seguirla) está ocupada por otra flecha. Quitar una flecha del tablero **solo libera celdas**, nunca ocupa ninguna. Así que una flecha que ya está libre sigue libre pase lo que pase después.

Consecuencia: el orden en que retires las flechas libres da igual, nunca te quedas atascado por elegir mal. Un tablero tiene solución si y solo si el grafo "A espera a B" no tiene ciclos (y ninguna flecha choca con su propia cola). El solver es un orden topológico (Kahn) sobre ese grafo, en tiempo casi lineal.

### El generador

Imagina el tablero ya resuelto, vacío, y la partida rebobinada: cada flecha vuelve a entrar desde fuera del tablero recorriendo su rayo de salida al revés, y se aparca.

La única regla al colocar una flecha nueva: **su rayo de salida tiene que estar vacío en ese momento**.

```
paso 1: entra A          paso 2: entra B, tapando el rayo de A

. . . .                  . . ^ .
a a > .                  a a b .
. . . .                  . . . .
```

En el paso 1, A entra por la derecha porque esa fila está libre. En el paso 2, la cola de B cae justo sobre el rayo de A, y eso es legal porque el rayo de B (hacia arriba) está vacío.

Al jugar hacia delante, las flechas salen en el orden inverso al que entraron: primero B, luego A. Y cuando le toca a A, su rayo está exactamente igual de vacío que cuando entró, porque todo lo que se colocó después ya se ha ido.

El invariante es una sola frase: **el rayo de una flecha solo puede quedar tapado por flechas colocadas después que ella**. Esas flechas posteriores son las que la bloquean al empezar, y siempre salen antes. No puede formarse ningún ciclo, así que todas las semillas dan un tablero con solución, sin reintentos ni descartes.

Dos detalles que lo hacen jugable:

- **Rellenar huecos sin romper nada.** Al final, las colas crecen hacia celdas vacías vecinas, pero la cola de la flecha *k* solo puede ocupar una celda si todos los rayos que pasan por ella son de flechas anteriores a *k*. Es el mismo invariante aplicado a las colas, y de paso impide que una flecha crezca dentro de su propio camino.
- **Profundidad a voluntad.** Un parámetro `depthBias` hace que las flechas nuevas prefieran apoyarse sobre las cadenas de espera más largas (una celda sobre una cadena de altura *h* pesa como `(1 + 8·bias)^h`). Con 0 sale un tablero ancho, con muchas flechas libres; con 1, uno profundo y secuencial.

El orden de construcción se guarda como "solución prevista", pero las pruebas no se fían de él: un solver independiente vuelve a resolver cada tablero y una simulación celda a celda reproduce la partida.

## Dificultad

La dificultad se mide sobre el grafo de dependencias, no a ojo:

| Componente | Qué mide | Peso |
|---|---|---|
| Tamaño | raíz cuadrada del número de flechas | 3,5 |
| Profundidad | la cadena de espera más larga | 1,5 |
| Escasez | lo pocas que son, de media, las flechas libres en cada paso | 20 |
| Trampa lejana | la flecha parece libre cerca de la punta, pero choca dos o más celdas más allá | 1,5 |
| Trampa oculta | choca después de un giro, contra el cuerpo de otra flecha cuya punta no está en el camino | 3 |

Las trampas se cuentan a lo largo de la partida, no solo en el tablero inicial, porque es al ir vaciando cuando una flecha empieza a parecer libre. Los pesos se calibraron para que ningún componente domine la puntuación.

La progresión no pide "un nivel de dificultad 40": para cada nivel genera 12 candidatos y elige el que ocupa cierto puesto (cuantil) dentro de ese grupo. El cuantil sube dentro de cada tamaño de tablero, y cada cinco niveles (salvo al estrenar tamaño) hay uno más suave para descansar.

## Reto diario sin servidor

La semilla del reto sale de la fecha local (`AAAA-MM-DD`) pasada por un hash FNV-1a y un PRNG propio (mulberry32). Todo el mundo recibe el mismo tablero el mismo día sin que nada salga del teléfono.

Para que eso sea cierto en cualquier navegador, el camino que elige el tablero no usa `Math.log` ni `Math.pow`: la especificación de JavaScript permite que esas funciones redondeen distinto según el motor. Las potencias se calculan multiplicando y el tamaño usa `Math.sqrt`, que sí está exactamente definida. Una prueba fija el tablero del 2026-12-10 para detectar cualquier cambio.

## Colisiones

Cada flecha se mueve como una serpiente: tras *k* pasos, el segmento *i* está en la posición *i + k* de su recorrido. En cada paso se comprueba cada segmento contra las demás flechas y contra su propio cuerpo, así que una flecha en espiral cuyo rayo cruza su propia cola queda bloqueada aunque nadie más esté en medio. El solver usa la misma regla que la animación, y una prueba compara el solver con una búsqueda por fuerza bruta en 600 tableros aleatorios.

## Sin conexión

El service worker es propio, unas pocas decenas de líneas. Al compilar, un plugin de Vite le escribe la lista exacta de archivos generados y una versión calculada con el hash de su contenido. Al instalarse lo guarda todo; al activarse borra las cachés anteriores. Las navegaciones devuelven `index.html` desde la caché, así que cualquier URL de la app abre sin red.

`npm run e2e` lo comprueba de verdad: sirve el build, espera a que el service worker controle la página, corta la red, recarga, juega un movimiento, abre el reto diario y simula un despliegue nuevo para verificar que la caché vieja se sustituye.

## Accesibilidad e interfaz

- Se juega entero con teclado: las flechas del teclado mueven el foco entre flechas y Enter o Espacio las activa. Un lector de pantalla anuncia cada movimiento.
- Respeta `prefers-reduced-motion` y el tema claro u oscuro del sistema. Los contrastes de texto cumplen WCAG AA en ambos.
- Zonas táctiles de 44 px o más (los botones de juego, 48 px). En horizontal, los botones pasan a una columna lateral y los tableros altos se dibujan girados para que las celdas no se encojan; es el mismo puzzle traspuesto (mismos bloqueos, misma solución) y la partida se conserva.
- El sonido viene apagado y se sintetiza al momento con Web Audio, sin archivos de audio.

## Pruebas

95 pruebas con Vitest sobre la lógica pura, entre ellas:

- propiedades del generador en 800 semillas: tablero válido, con solución, determinista, sin flechas que choquen consigo mismas;
- solver contra fuerza bruta en 600 tableros aleatorios;
- la curva de progresión sube de media cada diez niveles;
- fechas del reto diario con cambios de hora y años bisiestos;
- guardado que sobrevive a datos corruptos y a un `localStorage` que lanza errores.

La integración continua ejecuta tipos, pruebas, build y la prueba sin red en cada pull request; al fusionar en `main` se publica en GitHub Pages.
