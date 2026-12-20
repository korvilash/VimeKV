# Acceso web por HTTP y HTTPS

El escritorio inicia el acceso público solo cuando pulsas **Hacer público**. Puedes mantener la red local desactivada. El botón comparte toda la biblioteca y el progreso común con los dispositivos que vincules. No permite administrar archivos desde Internet.

## Elige el proveedor

| Opción | Uso recomendado | Requisitos |
| --- | --- | --- |
| Cloudflare Quick Tunnel | Probar el enlace, el QR y la vinculación temporal | cloudflared, conexión saliente y sin dominio propio |
| HTTP directo | Acceso sin cifrar, desaconsejado en Internet | IPv4 pública o dominio y puerto TCP entrante |
| Dominio y Caddy | Acceso habitual desde fuera de casa para tus propios vídeos | Dominio propio o DuckDNS, Caddy e IP pública con puertos entrantes |

Los [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) son gratuitos, cambian de nombre en cada arranque, admiten como máximo 200 solicitudes simultáneas y carecen de garantía de disponibilidad. Cloudflare aplica [restricciones a la distribución de vídeo](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/delivering-videos-with-cloudflare/) también a los nombres públicos de Tunnel. No cuentes con el plan gratuito para servir tu videoteca. Usa la opción directa de DuckDNS para reproducir vídeos sin pasar por la red de Cloudflare.

## En casa por HTTP

En **Conectar una TV o navegador** activa la IP privada del PC y genera un código. Con el dispositivo en la misma red abre la dirección que aparece, por ejemplo `http://192.168.1.20:4789`. Escribe el código local. No reenvíes el puerto 4789 en el router. La dirección 127.0.0.1 está reservada para la API del propio PC.

## HTTP directo sin Cloudflare

**HTTP permite que alguien que intercepte la conexión lea o modifique la comunicación, incluidos el código, la contraseña, las credenciales y los vídeos.** Para Internet recomendamos HTTPS directo con Caddy. No reutilices contraseñas.

1. Comprueba que tienes IPv4 pública y puedes recibir conexiones. Con CGNAT necesitas que el operador te proporcione una IP pública o usar otra vía de acceso. Reserva una IP local para el PC.
2. En el router reenvía, por ejemplo, TCP 8096 al puerto TCP 8096 del PC y permite la entrada en el cortafuegos. Elige un puerto libre entre 1024 y 65535 salvo 4789.
3. En **Acceso por Internet** selecciona **HTTP directo · Sin cifrado**. Escribe la IPv4 pública o el dominio que apunta a ella, sin protocolo ni ruta. Indica el mismo puerto, acepta el aviso y pulsa **Hacer público**. El servidor escucha en todas las interfaces IPv4 mientras esté activo.
4. Abre el enlace generado, por ejemplo `http://videos.example.org:8096`, desde datos móviles. El QR no confirma la conectividad externa. Vincula con el código público. Si cambia tu IP pública actualiza el DNS o vuelve a publicar con la nueva IP.
5. Pulsa **Desactivar acceso público** al terminar y retira las reglas que ya no uses.

## A. Probar un túnel temporal sin abrir puertos

1. Instala [cloudflared desde Cloudflare](https://developers.cloudflare.com/tunnel/downloads/). En Windows guarda el binario de tu arquitectura como cloudflared.exe en una carpeta del PATH. En macOS puedes usar `brew install cloudflared`. En Linux elige el paquete oficial de tu distribución y arquitectura.
2. Cierra y abre una terminal. Ejecuta `cloudflared --version`. Si ya tienes un túnel administrado, comprueba los posibles conflictos con los archivos de configuración de .cloudflared antes de iniciar uno temporal.
3. En la raíz del proyecto ejecuta `npm ci` y luego `npm start` desde esa terminal. Selecciona **Cloudflare · Pruebas temporales** en **Acceso por Internet**. No hace falta iniciar sesión ni ejecutar otro túnel a mano.
4. Si quieres una contraseña adicional, escríbela antes de publicar. Se admiten entre 8 y 128 caracteres. Pulsa **Hacer público**. Puedes cancelar durante el arranque.
5. Espera hasta un minuto. SimpleStream lee el nombre aleatorio de cloudflared, comprueba por HTTPS la identidad del servidor y entonces muestra la URL y el QR. Si falla, revisa el PATH, la conectividad del proveedor y su configuración. El acceso se cierra al vencer el plazo.

## B. Compartir directamente con un dominio y Let's Encrypt

1. Comprueba que tienes una IPv4 pública y que tu proveedor permite conexiones entrantes. Si estás tras CGNAT, solicita una IP pública al operador. No abras puertos si no controlas la red.
2. Apunta el registro A de tu dominio a tu IPv4 pública sin proxy, o crea un nombre en [DuckDNS](https://www.duckdns.org/), por ejemplo mi-cine.duckdns.org. Configura la IPv4 pública de tu conexión. Si cambia, usa su [actualizador oficial](https://www.duckdns.org/install.jsp) o la función de DNS dinámico del router. No introduzcas el token de DuckDNS en SimpleStream. Elimina registros IPv6 incorrectos si los hubiera.
3. Instala [Caddy 2](https://caddyserver.com/docs/install) en el PATH. Ejecuta `caddy version`. SimpleStream crea su propio proceso, por lo que 8080 y 8443 deben estar libres. No necesita permisos de administrador para esos puertos.
4. Reserva la IP privada del PC en el router. Redirige únicamente TCP 80 externo al 8080 del PC y TCP 443 externo al 8443 del PC. Permite esas conexiones entrantes a Caddy en el cortafuegos. **Nunca redirijas el puerto 4789**. No uses la opción DMZ.
5. Abre SimpleStream, selecciona **HTTPS directo · Caddy y dominio propio**, escribe el dominio completo sin prefijo ni ruta y elige una contraseña adicional si quieres. Pulsa **Hacer público**.
6. Caddy solicita y mantiene el certificado de Let's Encrypt mientras está en marcha. El gestor espera hasta tres minutos y valida el certificado con el nombre del dominio y la identidad de la API local. Si falla, revisa DNS, puertos y cortafuegos antes de repetir. Conserva los datos de Caddy entre reinicios para reutilizar los certificados. Consulta la [guía de HTTPS automático](https://caddyserver.com/docs/automatic-https).
7. Prueba la URL desde un teléfono con datos móviles y Wi-Fi apagado. Esta prueba confirma el acceso exterior del router. La comprobación de certificado que hace el PC no verifica el reenvío desde Internet. Algunos routers no admiten acceder al dominio público desde la propia red.

## Vincular y desconectar

- En móvil abre el enlace o escanea el QR. En Samsung TV, desde el teclado de IP, pulsa izquierda sobre el 1 y OK en **Dirección HTTP o HTTPS**. Introduce la URL completa, incluido el puerto para HTTP y confirma. Si ya hay otro servidor guardado, usa **Servidor → Olvidar y cambiar**.
- Envía el código público por separado a la persona elegida. No uses el código LAN. Caduca a los dos minutos, se consume al vincular y se bloquea después de cinco intentos fallidos. Si configuraste contraseña se requieren ambos datos. Usa **Nuevo código** para cada dispositivo.
- El QR contiene únicamente la URL. El navegador guarda el token en la sesión de la pestaña y la TV en su almacenamiento local. Los tokens remotos solo son válidos durante la publicación actual. Tras iniciar otra publicación, genera códigos nuevos aunque el dominio sea el mismo.
- El botón **Revocar** corta el acceso de ese dispositivo. **Desactivar acceso público** cierra el origen y las sesiones externas, invalida las credenciales temporales y termina el proceso del proveedor. La red local sigue funcionando. Los datos ya descargados o almacenados en el búfer pueden seguir visibles.
- Al cerrar el gestor también se desactiva la publicación. Si dejas de usar el acceso directo, retira las reglas del router y del cortafuegos. SimpleStream no modifica esas reglas.
- No compartas enlaces internos de reproducción ni registres las rutas de los vídeos, ya que contienen permisos temporales. En el acceso público se aplican ventanas de un minuto con 360 peticiones por IP, 10 intentos de vinculación por IP y 2400 solicitudes globales. La respuesta 429 incluye Retry-After.

## Comprobar la instalación

Con el enlace activo, abre una pestaña privada desde otra red. Antes de vincular debes ver el formulario sin títulos ni portadas. Comprueba que el mismo código no funciona dos veces. Con DuckDNS, reproduce un vídeo, avanza y revisa la sesión en el PC. Pulsa **Desactivar acceso público** y vuelve a cargar la página externa. No debe permitir nuevas lecturas. Una TV conectada por LAN debe seguir funcionando.

Las pruebas automatizadas se ejecutan con `npm test`. Para probar solo la publicación usa `node --test test/public.test.js`. Las pruebas crean un servidor local, simulan los procesos externos, decodifican el QR y comprueban certificados de prueba con OpenSSL cuando está disponible. No solicitan certificados públicos ni publican la biblioteca.
