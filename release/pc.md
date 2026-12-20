## SimpleStream 1.1.0 para Windows

Web adaptable para móvil, tablet, PC y TV con controles táctiles y por flechas. Abre la dirección de la red local en tu navegador y usa el código del PC. Para Internet puedes elegir HTTPS con dominio propio y Caddy o HTTP directo con puerto configurable. HTTP transmite los datos sin cifrar. Recomendamos HTTPS.

Servidor y gestor de vídeos para Windows x64. Descarga **SimpleStream-Setup.exe** y ejecuta el asistente. Incluye FFmpeg y ffprobe 8.1.1. El instalador no lleva firma Authenticode.

1. Abre SimpleStream y arrastra un vídeo. Puedes elegir una portada y subtítulos.
2. En **Conectar una TV o navegador**, activa la red local y genera el código.
3. Instala el [cliente para Samsung TV](https://github.com/korvilash/VimeKV/releases/tag/v1.1.0-tizen) y vincúlalo con la IP del PC y el código.

El acceso por Internet viene desactivado. Consulta la [guía HTTPS](https://github.com/korvilash/VimeKV/blob/v1.1.0-pc/HTTPS.md) para instalar el proveedor que necesites. La biblioteca queda en la carpeta .simplestream de tu usuario.

[FFmpeg GPLv3, compilación de Gyan](https://github.com/GyanD/codexffmpeg/releases/tag/8.1.1) · [Código fuente de FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/239f2c733d). La licencia y la configuración de compilación se incluyen en resources/tools.
