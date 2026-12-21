## SimpleStream 1.2.0 para Windows

**Actualiza también la TV.** SimpleStream sustituye los códigos por cuentas personales y añade una animación de entrada que puedes saltar. Los dispositivos recuerdan la sesión hasta 30 días. Desactivar el acceso público cierra todas las sesiones de Internet. Si usas HTTP las contraseñas viajan sin cifrar. Usa una clave exclusiva y, de ser posible, HTTPS.

Servidor y gestor de vídeos para Windows x64. Descarga **SimpleStream-Setup.exe** y ejecuta el asistente. Incluye FFmpeg y ffprobe 8.1.1. El instalador no lleva firma Authenticode.

1. Crea primero tu cuenta en **Usuarios** para heredar el progreso anterior. Añade después las cuentas de los invitados. Todos verán la biblioteca, cada uno con su propio progreso.
2. En **Conectar una TV o navegador**, activa la red local. Para invitados externos usa **Acceso por Internet**.
3. Instala el [cliente para Samsung TV](https://github.com/korvilash/VimeKV/releases/tag/v1.2.0-tizen) e inicia sesión con tu cuenta.

El acceso por Internet viene desactivado. Consulta la [guía HTTPS](https://github.com/korvilash/VimeKV/blob/v1.2.0-pc/HTTPS.md) para instalar el proveedor que necesites. La biblioteca queda en la carpeta .simplestream de tu usuario.

[FFmpeg GPLv3, compilación de Gyan](https://github.com/GyanD/codexffmpeg/releases/tag/8.1.1) · [Código fuente de FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/239f2c733d). La licencia y la configuración de compilación se incluyen en resources/tools.
