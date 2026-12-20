# SimpleStream · Fase 1

Gestor de vídeos personales con servidor local. El programa de escritorio y el modo de terminal usan la misma biblioteca. Ejecuta uno cada vez. Al cerrar el programa se detiene el servidor.

## Probar el gestor

1. Instala Node.js 24 con npm y FFmpeg con ffprobe y el codificador libx264. Comprueba en una terminal que funcionan `node -v`, `ffmpeg -version` y `ffprobe -version`.
2. Abre esa terminal en la carpeta que contiene package.json y ejecuta `npm ci`. La primera ejecución del gestor puede descargar Electron.
3. Ejecuta `npm start`. Arrastra un vídeo a la ventana o pulsa en el recuadro. Revisa el título y la descripción. Puedes elegir una imagen JPEG, PNG o WebP.
4. Si el vídeo ya es MP4 H.264 de 8 bits yuv420p con audio AAC o sin audio, deja la conversión desactivada. Para otros formatos activa la casilla. Se convierten el primer vídeo y todas las pistas de audio a H.264 y AAC estéreo. La conversión no incorpora subtítulos en esta fase.
5. Pulsa **Importar a mi biblioteca**. Copia el enlace de la tarjeta y ábrelo en el navegador del mismo ordenador. Adelanta la reproducción para probar el acceso por rangos.

La copia y las portadas ocupan espacio adicional. Los originales permanecen intactos. Los datos se guardan en la carpeta .simplestream del usuario. Puedes elegir otra ubicación con la variable SIMPLESTREAM_DATA antes de arrancar. Para hacer una copia de seguridad cierra la aplicación y copia toda la carpeta, incluida library.sqlite y las carpetas con UUID.

## Modo terminal y pruebas

Para servidores sin escritorio basta con `npm ci --omit=dev`. Ejecuta `npm run server` para abrir la biblioteca existente o importa un vídeo al arrancar con esta orden.

```sh
npm run server -- --file "Viaje.mkv" --title "Viaje" --description "Verano" --convert
```

Puedes añadir `--poster "foto.jpg"`. Pulsa Ctrl+C para terminar. Con `npm test` se crean vídeos sintéticos temporales y se comprueban la persistencia, la importación, la conversión, las portadas y los rangos HTTP.

## Arquitectura

Las flechas discontinuas indican funciones planificadas. La aplicación de escritorio importa por IPC y no ofrece rutas HTTP de administración.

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
  TV["Samsung Tizen"] -.->|Red local y emparejamiento| HTTP
  TV -.->|HTTPS| Tunnel["Cloudflare Tunnel"]
  Tunnel -.-> HTTP
```

| Carpeta | Responsabilidad |
| --- | --- |
| desktop | Ventana, puente IPC aislado, formulario, tarjetas y enlaces |
| server/library.js | SQLite, importación, conversión y generación de portadas |
| server/http.js | Lectura del catálogo y transmisión desde disco |
| server/cli.js | Arranque sin interfaz gráfica |
| test | Pruebas de integración con archivos reales |
| tizen (prevista) | Aplicación web para TV, mando y reproductor |

El servidor escucha en http://127.0.0.1:4789. Cualquier proceso de este equipo puede leer la biblioteca. Usa archivos propios de confianza. No expongas el puerto ni abras túneles en esta fase.

| Ruta local de lectura | Respuesta |
| --- | --- |
| /health | Estado JSON |
| /library | Lista por fecha de importación descendente |
| /video/:id | Identificador, título, descripción, duración en segundos y fecha Unix en milisegundos |
| /poster/:id?size=300 | JPEG de 300 o 600 píxeles de ancho. Por defecto 300 |
| /stream/:id | MP4 completo o parcial. HEAD consulta el tamaño. Un rango válido devuelve 206 y uno fuera del archivo devuelve 416 |

## Siguientes fases pendientes de aprobación

2. Definir los contratos de la API de red, la identificación de dispositivos y el emparejamiento con código de seis cifras de un solo uso y caducidad. La TV necesita localizar primero el servidor por descubrimiento o URL. Para resolver solo el código entre redes hará falta un servicio de intermediación.
3. Construir la cuadrícula Tizen, navegación por mando, memoria de foco y actualización del catálogo.
4. Integrar AVPlay con alternativa HTML5, pistas, subtítulos y progreso en SQLite. El reproductor enviará eventos periódicos para que el gestor muestre las sesiones activas y descarte las inactivas.
5. Activar el túnel HTTPS bajo demanda, QR, autenticación, límites y desconexión pública.
6. Validar en modelos Samsung, documentar compatibilidad, optimizar y publicar releases con el instalador de Windows y el WGT firmado.
