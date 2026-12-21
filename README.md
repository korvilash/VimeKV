# SimpleStream 1.2.0

[Instalador Windows x64](https://github.com/korvilash/VimeKV/releases/download/v1.2.0-pc/SimpleStream-Setup.exe) · [Paquete Samsung TV](https://github.com/korvilash/VimeKV/releases/download/v1.2.0-tizen/SimpleStream.wgt) · [Firma e instalación en TV](TIZEN.md) · [Acceso web](HTTPS.md)

## Ver vídeos desde el navegador

Actualiza el PC y la TV juntos. En el gestor local abre **Usuarios** y crea primero tu propia cuenta. Solo esa cuenta hereda los puntos de reanudación compartidos de versiones anteriores. Crea una cuenta por persona. Todos ven los mismos vídeos y cada cuenta mantiene su propio progreso entre la web y la TV. Las sesiones antiguas dejan de ser válidas.

El usuario admite de 2 a 32 letras sin tildes, números, punto, guion y guion bajo. Se guarda en minúsculas. Usa una contraseña exclusiva de 10 a 128 caracteres. **Cambiar contraseña** y **Suspender** cierran todas las sesiones de la persona en la red local y en Internet. **Activar** restaura el acceso con su historial. El gestor del PC sigue siendo de administración local, sin inicio de sesión.

Abre **Conectar una TV o navegador** y activa la IP local. Desde la misma red abre la dirección indicada e inicia sesión. Para Internet consulta la [guía de HTTP y HTTPS](HTTPS.md). La animación se muestra al abrir el gestor y al entrar en la biblioteca. Puedes omitirla con un toque o una tecla. Se respeta la preferencia del sistema para reducir el movimiento.

El instalador de Windows incluye FFmpeg y ffprobe. No tiene firma Authenticode. El WGT se distribuye para firmar en el momento de la instalación con Apps2Samsung. La instalación con Tizen Studio requiere el certificado de tu televisor.

Gestor de vídeos personales con servidor local. El programa de escritorio y el modo de terminal usan la misma biblioteca. Ejecuta uno cada vez. Al cerrar el programa se detiene el servidor.

## Ejecutar el gestor desde el código fuente

1. Instala Node.js 24 con npm y FFmpeg con ffprobe y el codificador libx264. Comprueba en una terminal que funcionan `node -v`, `ffmpeg -version` y `ffprobe -version`.
2. Abre esa terminal en la carpeta que contiene package.json y ejecuta `npm ci`. La primera ejecución del gestor puede descargar Electron.
3. Ejecuta `npm start`. Arrastra un vídeo a la ventana o pulsa en el recuadro. Revisa el título y la descripción. Puedes elegir una imagen JPEG, PNG o WebP.
4. Si el vídeo ya es MP4 H.264 de 8 bits yuv420p con audio AAC o sin audio, deja la conversión desactivada. Para otros formatos activa la casilla. Se convierten el primer vídeo y todas las pistas de audio a H.264 y AAC estéreo. Puedes seleccionar varios subtítulos externos en el formulario. La importación conserva las pistas de texto compatibles por separado.
5. Pulsa **Importar a mi biblioteca**. Copia el enlace de la tarjeta y ábrelo en el navegador del mismo ordenador. Adelanta la reproducción para probar el acceso por rangos.

La copia y las portadas ocupan espacio adicional. Los originales permanecen intactos. Los datos se guardan en la carpeta .simplestream del usuario. Puedes elegir otra ubicación con la variable SIMPLESTREAM_DATA antes de arrancar. Para hacer una copia de seguridad cierra la aplicación y copia toda la carpeta, incluida library.sqlite y las carpetas con UUID.

## Modo terminal y pruebas

Para servidores sin escritorio basta con `npm ci --omit=dev`. Ejecuta `npm run server` para abrir la biblioteca existente o importa un vídeo al arrancar con esta orden.

```sh
npm run server -- --file "Viaje.mkv" --title "Viaje" --description "Verano" --convert
```

Puedes añadir `--poster "foto.jpg"`. Pulsa Ctrl+C para terminar. Con `npm test` se crean vídeos sintéticos temporales y se comprueban la persistencia, la importación, la conversión, las portadas y los rangos HTTP.

## Arquitectura

La aplicación de escritorio importa por IPC y no ofrece rutas HTTP de administración.

```mermaid
flowchart TD
  UI["Gestor Electron"] -->|IPC| Main["Proceso principal"]
  Main --> Catalog["Biblioteca Node.js"]
  Catalog --> DB[("SQLite")]
  Catalog --> FF["FFmpeg y ffprobe"]
  FF --> Disk[("MP4 y JPEG")]
  Main --> HTTP["Express"]
  CLI["Terminal"] --> HTTP
  HTTP --> Catalog
  HTTP --> Disk
  Browser["Navegador local"] -->|GET y HEAD| HTTP
  TV["Samsung Tizen"] -->|Código y token| LAN["API LAN opcional"]
  LAN --> HTTP
  TV -->|HTTPS| Proxy["Caddy o Cloudflare"]
  Web["Navegador"] -->|HTTPS| Proxy
  Web --> LAN
  Web -->|HTTP opcional| Direct["Puerto público separado"]
  Direct --> HTTP
  Proxy --> Guest["API pública temporal"]
  Guest --> Catalog
  Guest --> Disk
```

| Carpeta | Responsabilidad |
| --- | --- |
| desktop | Ventana, puente IPC aislado, formulario, tarjetas, control de la red y dispositivos |
| server/library.js | SQLite, importación, conversión y generación de portadas |
| server/http.js | Lectura del catálogo y transmisión desde disco |
| server/public.js | Publicación temporal, proveedores, comprobación HTTPS, códigos QR y límites |
| web | Cliente adaptable para LAN e Internet |
| server/playback.js | Autorizaciones temporales, progreso por cuenta y sesiones de reproducción |
| server/users.js | Cuentas, credenciales con scrypt y migración del historial |
| server/pairing.js | Direcciones privadas e inicio, caducidad y revocación de sesiones |
| tizen/intro.js y tizen/intro.css | Animación compartida por los tres clientes |
| server/cli.js | Arranque sin interfaz gráfica |
| test | Pruebas de integración con archivos reales |
| tizen | Cliente web para Samsung TV, mando, cuentas, catálogo, ficha y reproductor |

El servidor escucha en http://127.0.0.1:4789. Cualquier proceso de este equipo puede leer la biblioteca. Usa archivos propios de confianza. No expongas este puerto a Internet. Para acceder desde fuera usa el botón del gestor y la [guía de HTTPS](HTTPS.md).

| Ruta local de lectura | Respuesta |
| --- | --- |
| /health | Estado JSON |
| /library | Lista por fecha de importación descendente |
| /video/:id | Identificador, título, descripción, duración en segundos y fecha Unix en milisegundos |
| /poster/:id?size=300 | JPEG de 300 o 600 píxeles de ancho. Por defecto 300 |
| /stream/:id | MP4 completo o parcial. HEAD consulta el tamaño. Un rango válido devuelve 206 y uno fuera del archivo devuelve 416 |

## Vincular un dispositivo en la red local

1. En **Conectar una TV o navegador**, elige la IPv4 privada del PC que pertenece a la misma red que la TV. Pulsa **Activar red local**. Si el cortafuegos lo solicita, permite el puerto TCP 4789 solo para tu red privada. No abras puertos del router.
2. En la TV introduce la IPv4 del PC y pulsa **Continuar**. Escribe el usuario y la contraseña con el teclado de la TV.
3. La web y la TV recuerdan la sesión hasta 30 días. En equipos compartidos pulsa **Salir** en la web o **Servidor → Cerrar sesión** en la TV.
4. **Desvincular** revoca el acceso de ese dispositivo. **Desactivar red** cierra las conexiones LAN. El gestor local sigue disponible.

La red empieza desactivada. Al reiniciar, ambos modos de arranque intentan recuperar la IP previamente habilitada. Si ya no está disponible, el servicio local sigue operativo. Desactiva la red antes de mover el ordenador a otra red. HTTP no cifra los vídeos, contraseñas ni tokens. Usa HTTP solo en una red privada de confianza. El acceso público es independiente y se inicia manualmente.

Con las cuentas ya creadas, usa `npm run server -- --lan 192.168.1.25` sustituyendo la IP de ejemplo por la del PC. Vuelve al modo local con `npm run server -- --lan off`.

### Contrato LAN v1

La API LAN se vincula solo a la dirección elegida. No expone controles de administración. Admite OPTIONS para CORS y no usa cookies.

| Operación | Resultado |
| --- | --- |
| GET /health | Público. Devuelve ok, name, serverId y apiVersion |
| POST /login | JSON con username, password y name del dispositivo. Devuelve 201 con id, username, serverId y token de 64 caracteres hexadecimales |
| POST /logout | Revoca la sesión y detiene su reproducción |
| GET /device | Identidad vinculada con id, name, created y serverId |
| GET /library?limit=24&offset=0 | Array de vídeos, entre 1 y 100 por página. X-Total-Count indica el total. La consulta refleja las importaciones ya finalizadas |
| GET /video/:id, /poster/:id y /stream/:id | Mismos datos que en el PC. Se admiten HEAD y Range para el MP4 |

Salvo health, login, el MP4 temporal de sesión y las comprobaciones OPTIONS se exige la cabecera `Authorization: Bearer TOKEN`. El cliente debe conservar la dirección, serverId y token para reconectar, comparar serverId antes de enviar el token y borrar las credenciales rechazadas. El servidor solo guarda la huella SHA-256 del token aleatorio. Nunca lo pongas en la URL.

El acceso devuelve 400 si faltan campos, 401 si las credenciales se rechazan, 413 si el cuerpo supera 2 KiB y 429 tras diez intentos por IP en un minuto. Un token rechazado devuelve 401. Una caída de red permite reintentar sin borrar la sesión.

## Cliente Samsung TV

La carpeta `tizen/` es la raíz del proyecto web de TV. Contiene config.xml, la interfaz a 1920 × 1080 y JavaScript sin dependencias de ejecución. La versión mínima declarada es Tizen 5.5, pendiente de validación en hardware. Para una prueba de escritorio puedes abrir `tizen/index.html` en un navegador de escritorio a 1920 × 1080 y usar el teclado con el servidor LAN activado. Utiliza la IP que aparece en **Conectar una TV o navegador**, ya que la dirección de bucle local del gestor no expone el inicio de sesión.

| Control | Función |
| --- | --- |
| Flechas y OK | Desplazar el foco y elegir. El teclado incluye un acceso rápido a 192.168. y usa 4789 por defecto |
| Izquierda y derecha en el borde de una fila | Cambiar de página si está disponible |
| Arriba desde la primera fila | Seleccionar categoría o abrir Servidor |
| OK sobre una portada | Abrir la ficha con título, descripción, duración y portada de 600 px |
| Arriba y abajo en la ficha | Desplazar el texto de una descripción larga |
| Atrás (10009) o Escape | Volver a la portada seleccionada. Desde la cuadrícula vuelve a la primera página, luego a los filtros y finalmente sale |
| Servidor → Cerrar sesión | Cambiar de usuario en el mismo servidor. Usa Cambiar servidor para introducir otra dirección |

El cliente muestra ocho tarjetas por página, conserva hasta 32 portadas en memoria y consulta los cambios cada 15 segundos. El parámetro opcional de /library llamado `category` admite `all`, `short` (menos de 1200 segundos), `long` (a partir de 1200 segundos) y `continue` (progreso pendiente por orden de actualización). Se aplica antes del límite y del desplazamiento. Si se interrumpe la conexión, los reintentos van de 2 a 30 segundos. No hay descubrimiento automático de servidores en esta versión.

## Reproducción en TV

Abre una ficha y pulsa **Reproducir** o **Continuar**. Cuando haya progreso también puedes elegir **Desde el inicio**. El filtro **Continuar viendo** recoge los vídeos pendientes de la biblioteca. El progreso se comparte entre dispositivos de la misma cuenta. Si dos reproducen el mismo título se conserva el último cambio de posición recibido. Los avisos repetidos de una TV en pausa no reemplazan el avance de otra.

| Mando durante la reproducción | Acción |
| --- | --- |
| OK o Play/Pause | Alternar reproducción y pausa |
| Play o Pause | Reproducir o pausar |
| Izquierda / derecha o retroceso / avance | Saltar 10 segundos |
| Arriba | Siguiente pista de audio. Para AVPlay reanuda antes de cambiarla |
| Abajo | Siguiente subtítulo. Después de la última pista se desactivan |
| Atrás o Stop | Guardar el punto actual y volver a la ficha |

Se intenta primero [AVPlay de Samsung](https://developer.samsung.com/smarttv/develop/guides/multimedia/media-playback/using-avplay.html). Si no está disponible o falla, se abre el MP4 con HTML5. En HTML5 la selección de audio depende de que el motor exponga audioTracks. Si ambos reproductores fallan hay un reintento automático. Si persiste el error comprueba la red y prueba la conversión a H.264/AAC.

Al importar se extraen subtítulos de texto compatibles con FFmpeg (por ejemplo mov_text, SubRip, WebVTT y ASS) y se guardan en SQLite como WebVTT. También puedes añadir archivos UTF-8 SRT, VTT, ASS o SSA, hasta 4 MB por pista convertida. En terminal repite `--subtitles "archivo.srt"` por cada archivo. El reproductor muestra texto plano, sin estilos avanzados ni subtítulos de imagen. Los vídeos antiguos conservan las pistas que su reproductor nativo pueda leer. Para extraer subtítulos de un original convertido antes de la fase 4 hay que volver a importarlo.

### Sesiones y API

El gestor del PC muestra el dispositivo, título, estado y minuto de cada sesión. La TV informa al iniciar, al cambiar de estado, cada cinco segundos y al salir. Si pierde la conexión queda guardada la última posición recibida. Al terminar el vídeo se borra el punto de reanudación.

| Ruta | Uso |
| --- | --- |
| POST /play/:id | Con Bearer. Abre una sesión por dispositivo. Devuelve ticket, position en segundos y subtitles |
| GET o HEAD /media/:ticket/video.mp4 | Dirección temporal limitada a ese vídeo. Admite Range sin enviar la credencial permanente al reproductor |
| POST /progress/:id | Con Bearer. JSON con ticket, seq creciente, position y state (playing, paused, stopped o ended). Devuelve 204 o 409 si la sesión ha caducado |
| GET /library?category=continue | Con Bearer. Vídeos pendientes, con la posición de cada uno |

El enlace temporal permite leer el vídeo mientras la sesión esté activa. No lo compartas ni lo registres. Se invalida al salir, revocar el dispositivo, iniciar otra sesión en la misma TV, desactivar la red o pasar 45 segundos sin avisos. Los permisos de reproducción de la LAN y los de Internet son independientes.

Consulta [TIZEN.md](TIZEN.md) para firmar, instalar, depurar y comprobar la compatibilidad con tu modelo.

## Acceso público HTTP y HTTPS

En **Acceso por Internet** elige el proveedor y pulsa **Hacer público**. Todos los usuarios activos podrán iniciar sesión. El QR solo contiene la URL. La publicación y sus sesiones terminan cuando cierras el gestor. El progreso permanece guardado.

Consulta la [guía de publicación](HTTPS.md). Las sesiones locales y públicas son independientes. HTTP transmite la contraseña y el vídeo sin cifrar. Recomendamos HTTPS para Internet.

### Validación

Con Node 24, FFmpeg y ffprobe ejecuta `npm ci` y `npm test`. Para probar únicamente la TV usa `node --test test/tizen.test.js`. Las pruebas usan el servidor HTTP real en puertos locales y FFmpeg para decodificar vídeo con dos pistas de audio. Simulan la pantalla, el mando, AVPlay y HTML5 con jsdom. No validan el diseño gráfico, el decodificador ni la instalación en una TV.

## Construir los paquetes

Tras ejecutar `npm ci`, usa `npm run build:win` en Windows x64 para generar dist/SimpleStream-Setup.exe. El proceso descarga FFmpeg Essentials 8.1.1 de Gyan, comprueba SHA-256 e incluye sus ejecutables, licencia GPLv3 e información de compilación. Se necesita curl en el PATH. [Fuentes de FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/239f2c733d).

Para la TV ejecuta `npm run package:wgt`. Los pasos para firmar con un perfil Samsung y las alternativas de instalación se explican en [TIZEN.md](TIZEN.md).

El flujo de publicación se ejecuta al actualizar release/version en main o desde GitHub Actions. Usa las notas de release/pc.md y release/tizen.md. Comprueba el paquete de TV minificado y ejecuta una instalación silenciosa del EXE en Windows antes de publicar ambos archivos con sus sumas SHA-256. No sustituye una release existente.
