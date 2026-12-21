# SimpleStream en una Samsung TV

Descarga [SimpleStream.wgt](https://github.com/korvilash/VimeKV/releases/download/v1.2.0-tizen/SimpleStream.wgt). Este archivo usa el mismo método de instalación que Sonaris. El paquete público no incluye certificados. Apps2Samsung aplica las firmas de autor y distribuidor para tu dispositivo durante la instalación. Para usar Tizen Studio directamente, sigue el segundo método.

## Instalar con Apps2Samsung

1. Conecta el PC y la TV a la misma red. Anota sus direcciones IP privadas.
2. En la TV abre Smart Hub → Apps → Ajustes de aplicaciones e introduce **12345**. Según el modelo se introduce directamente en Apps. Activa Developer Mode, escribe la IP del equipo que va a instalar y reinicia el televisor. Comprueba el indicador Develop Mode en Apps.
3. Descarga [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) en el equipo instalador. Selecciona la TV por su IP y la opción de instalar un WGT propio. Elige SimpleStream.wgt sin descomprimirlo.
4. Si el instalador lo pide, inicia sesión en Samsung desde el navegador del mismo equipo. Deja que cree el certificado para el DUID de esa TV, firme e instale la aplicación. Conserva el perfil de autor para las actualizaciones. Si solo quieres generar una copia firmada, la CLI de Apps2Samsung ofrece esta orden desde la carpeta de descarga, sustituyendo la IP de ejemplo.

```sh
apps2samsung-cli sign SimpleStream.wgt -o SimpleStream-signed.wgt --tv 192.168.1.50
```

5. Instala y ejecuta [SimpleStream para Windows](https://github.com/korvilash/VimeKV/releases/tag/v1.2.0-pc). Crea tu cuenta en **Usuarios**. Activa la LAN en **Conectar una TV o navegador**, abre la aplicación de TV, indica la IP del PC e inicia sesión con tu usuario y contraseña. Para cambiar de usuario abre **Servidor → Cerrar sesión**.

## Compilar y firmar con Tizen Studio

1. Instala Tizen Studio con Web CLI, TV Extensions y Samsung Certificate Extension. Activa Developer Mode como se indica arriba.
2. En Device Manager agrega la TV mediante su IP y el puerto 26101. Pulsa Connect y comprueba que aparece conectada.
3. En Tools → Certificate Manager crea un perfil Samsung para TV. Crea o importa tu certificado de autor y añade un certificado de distribuidor con privilegio Public y el DUID de la TV conectada. Conserva la copia de seguridad fuera del repositorio. En Device Manager usa **Permit to install applications** si está disponible.
4. Desde la raíz de VimeKV, con Node.js 24 y Tizen CLI en el PATH, ejecuta en PowerShell lo siguiente. Sustituye el perfil y el nombre del dispositivo por los tuyos. Si la CLI no está en el PATH, configura TIZEN_CLI con la ruta absoluta a tizen.bat o tizen.

```powershell
npm ci
npm test
$env:TIZEN_SECURITY_PROFILE = "MiPerfilSamsung"
npm run package:wgt
tizen install -n SimpleStream-signed.wgt -t MiTV -- dist
tizen run -p SimpleSt03.SimpleStream -t MiTV
```

En Linux y macOS usa `export TIZEN_SECURITY_PROFILE=MiPerfilSamsung`. El script prepara los seis archivos optimizados y ejecuta `tizen package -t wgt -s MiPerfilSamsung -- directorio`. Comprueba que existen author-signature.xml y signature1.xml antes de entregar el paquete. Sin perfil, genera dist/SimpleStream.wgt para Apps2Samsung. La presencia de las firmas no garantiza que el distribuidor tenga el DUID correcto.

## Depurar con Web Inspector

Importa la carpeta tizen como proyecto web de TV en Tizen Studio, elige el perfil de firma y la TV conectada. En Project Explorer haz clic derecho en el proyecto y selecciona **Debug As → Tizen Web Application**. Web Inspector se abrirá al arrancar. Pulsa F5 si necesitas observar la carga inicial. Usa Console para los fallos de AVPlay, Network para el catálogo y las respuestas 206, y Performance para revisar la navegación. No compartas cabeceras Authorization, contraseñas ni enlaces temporales de reproducción de esos registros.

## Compatibilidad y diagnóstico

- El proyecto declara Tizen 5.5 como mínimo. La capacidad real depende de la serie, año, región y firmware. Prueba primero MP4 con H.264 de 8 bits, yuv420p y AAC estéreo. Para equipos antiguos empieza por 1080p a 30 fps. HEVC, VP9, AV1, Dolby y DTS varían entre modelos. El servidor entrega MP4 y puede convertir otros contenedores con FFmpeg. La conversión actual no reduce automáticamente la resolución ni la tasa de fotogramas.
- Si no hay audio alternativo en HTML5, comprueba si el navegador expone audioTracks. Cambia las pistas de AVPlay durante la reproducción. Para subtítulos de imagen usa una pista externa de texto. La importación admite SRT, VTT, ASS y SSA.
- Si la app no aparece o la firma falla, revisa Developer Mode, la IP del instalador, la fecha de la TV, la cuenta Samsung, el DUID y el autor de la instalación anterior. No publiques los certificados.
- Si hay un error de red, distingue el puerto LAN 4789 del puerto 26101 de instalación. Comprueba el cortafuegos y que el router no aísle los clientes Wi-Fi. El puerto del servidor local en 127.0.0.1 no permite emparejamiento.
- Si se bloquea CORS comprueba OPTIONS, Authorization y Range en la interfaz LAN o HTTPS. El proyecto declara acceso de red y CSP para HTTP y HTTPS. Ante un fallo TLS revisa fecha, dominio y cadena de certificados. No desactives la validación.
- Si hay tirones, prueba una conexión cableada y un vídeo de menor tasa de bits. El cliente muestra ocho portadas por página, descarga tres a la vez y conserva hasta 32 en memoria. Al salir del vídeo se cierran los recursos de reproducción.

## Referencias

[TV y modo desarrollador](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html) · [Certificados](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) · [CLI](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html) · [Web Inspector](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/web-inspector.html) · [Códecs por año](https://developer.samsung.com/smarttv/develop/specifications/media-specifications.html)
