# SimpleStream · Fase 2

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
  TV["Samsung Tizen · fase 3"] -.->|Código y token| LAN["API LAN opcional"]
  LAN --> HTTP
  TV -.->|HTTPS| Tunnel["Cloudflare Tunnel"]
  Tunnel -.-> LAN
```

| Carpeta | Responsabilidad |
| --- | --- |
| desktop | Ventana, puente IPC aislado, formulario, tarjetas, control de la red y dispositivos |
| server/library.js | SQLite, importación, conversión y generación de portadas |
| server/http.js | Lectura del catálogo y transmisión desde disco |
| server/pairing.js | Direcciones privadas, códigos efímeros y credenciales por dispositivo |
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

## Vincular un dispositivo en la red local

1. En **Conectar una TV**, elige la IPv4 privada del PC que pertenece a la misma red que la TV. Pulsa **Activar red local**. Si el cortafuegos lo solicita, permite el puerto TCP 4789 solo para tu red privada. No abras puertos del router.
2. Pulsa **Generar código**. Las seis cifras, incluidos los ceros iniciales, se muestran durante dos minutos. Generar otro o cancelar invalida el anterior. Tras cinco fallos hay que generar uno nuevo.
3. En esta fase puedes probar el cliente con el ejemplo de terminal inferior. La interfaz Tizen se construirá en la fase 3. El código autoriza el vínculo una vez localizada la IP del servidor. Por sí solo no identifica un servidor en Internet.
4. **Desvincular** revoca el token de esa TV e interrumpe sus conexiones. **Desactivar red** cierra el acceso LAN y cancela el código sin borrar las vinculaciones. El acceso desde el PC sigue disponible.

La red empieza desactivada. Al reiniciar, ambos modos de arranque intentan recuperar la IP previamente habilitada. Si ya no está disponible, el servicio local sigue operativo. Desactiva la red antes de mover el ordenador a otra red. HTTP no cifra los vídeos, códigos ni tokens. Usa esta versión solo en una red privada de confianza. El acceso público y HTTPS quedan pendientes.

En terminal puedes arrancar con `npm run server -- --lan 192.168.1.25 --pair` sustituyendo la IP de ejemplo por la del PC. Para volver al modo local arranca con `npm run server -- --lan off`. El argumento `--pair` imprime el código en la consola, así que evita guardar esa salida en registros compartidos.

### Contrato LAN v1

La API LAN se vincula solo a la dirección elegida. No expone controles de administración. Admite OPTIONS para CORS y no usa cookies.

| Operación | Resultado |
| --- | --- |
| GET /health | Público. Devuelve ok, name, serverId y apiVersion |
| POST /pair | JSON con code de seis cifras como texto y name de 1 a 64 caracteres. Devuelve 201 con id del dispositivo, serverId y token de 64 caracteres hexadecimales |
| GET /device | Identidad vinculada con id, name, created y serverId |
| GET /library?limit=24&offset=0 | Array de vídeos, entre 1 y 100 por página. X-Total-Count indica el total. La consulta refleja las importaciones ya finalizadas |
| GET /video/:id, /poster/:id y /stream/:id | Mismos datos que en el PC. Se admiten HEAD y Range para el MP4 |

Salvo health, pair y las comprobaciones OPTIONS se exige la cabecera `Authorization: Bearer TOKEN`. El cliente debe conservar la dirección, serverId y token para reconectar, comparar serverId antes de enviar el token y borrar las credenciales rechazadas. El servidor solo guarda la huella SHA-256 del token aleatorio. Nunca lo pongas en la URL.

Errores de vinculación: 400 para datos inválidos, 401 para código incorrecto, 410 si no hay código activo, 429 al agotar los intentos y 413 si el cuerpo supera 1 KiB. Un token rechazado devuelve 401. Una red desconectada requiere reintentar sin borrar la vinculación.

Ejemplo en PowerShell desde un segundo equipo de la misma red con el gestor abierto:

```powershell
$base = Read-Host "URL del servidor que muestra el PC"
$body = @{code = (Read-Host "Código de seis cifras"); name = "Prueba de TV"} | ConvertTo-Json
$device = Invoke-RestMethod -Uri "$base/pair" -Method Post -ContentType "application/json" -Body $body
$headers = @{ Authorization = "Bearer $($device.token)" }
Invoke-RestMethod -Uri "$base/device" -Headers $headers
Invoke-RestMethod -Uri "$base/library?limit=12&offset=0" -Headers $headers
```

## Siguientes fases pendientes de aprobación

3. Construir la cuadrícula Tizen, navegación por mando, memoria de foco y actualización del catálogo.
4. Integrar AVPlay con alternativa HTML5, pistas, subtítulos y progreso en SQLite. El reproductor enviará eventos periódicos para que el gestor muestre las sesiones activas y descarte las inactivas.
5. Activar el túnel HTTPS bajo demanda, QR, autenticación, límites y desconexión pública.
6. Validar en modelos Samsung, documentar compatibilidad, optimizar y publicar releases con el instalador de Windows y el WGT firmado.
