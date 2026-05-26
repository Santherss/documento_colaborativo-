# Editor de Texto Colaborativo en Tiempo Real

[![Node.js Version](https://img.shields.io/badge/node-%3E%3D%2018.0.0-blue.svg)](https://nodejs.org)
[![PostgreSQL](https://img.shields.io/badge/database-PostgreSQL-blue.svg)](https://www.postgresql.org)
[![Yjs Engine](https://img.shields.io/badge/CRDT-Yjs%20Engine-teal.svg)](https://github.com/yjs/yjs)
[![Licence](https://img.shields.io/badge/license-MIT-green.svg)](https://opensource.org/licenses/MIT)

Un editor de texto enriquecido multiusuario en tiempo real (estilo Google Docs) diseñado con una arquitectura moderna de alta velocidad, persistencia tolerante a fallos en PostgreSQL y un motor de resolución de conflictos matemáticos en memoria basado en Yjs (algoritmos CRDT).

---

## Arquitectura General y Flujo de Datos

El sistema implementa un modelo Híbrido de RAM y Disco para ofrecer una latencia mínima de sincronización junto con una sólida seguridad de almacenamiento:

1. *Tiempo Real en RAM (Servidor y Clientes):* Cada documento activo se procesa en la memoria RAM del servidor mediante una instancia activa de `Y.Doc`. Los navegadores de los clientes abren conexiones bidireccionales permanentes de WebSockets. Cada letra, selección o cambio de formato se propaga en milisegundos a través del servidor a los demás participantes.
2. *Persistencia en Base de Datos (PostgreSQL):* Para no saturar PostgreSQL, el servidor cuenta con un temporizador debounce que consolida los cambios realizados y los escribe de forma asíncrona en la base de datos únicamente cuando el documento entra en un estado de inactividad (1 segundo sin teclear).
3. *Vaciado de RAM (Garbage Collector Manual):* Cuando el último participante abandona una sala, el servidor realiza un guardado final inmediato (flush) en PostgreSQL y elimina el documento de su memoria RAM, optimizando el consumo de recursos a nivel de servidor de forma dinámica.

```
[ NAVEGADOR - Usuario A ]               [ NAVEGADOR - Usuario B ]
   │                                       │
   ├── (Quill Editor)                      ├── (Quill Editor)
   ├── (y-quill Binding)                   ├── (y-quill Binding)
   └── (Yjs RAM Document)                  └── (Yjs RAM Document)
         ▲                                       ▲
         └── [ WebSocket Tunnel (wss) ]          └── [ WebSocket Tunnel (wss) ]
                     │                                 │
                     ▼                                 ▼
           [ SERVIDOR NODE.JS (WebSockets ws + RAM de la Sala) ]
                     │
                     ├─── (Temporizador Debounce 1s de Inactividad)
                     ▼
           [ CAPA DE PERSISTENCIA (y-postgresql) ]
                     │
                     └─── (Guardado Binario BYTEA en PostgreSQL)
```
---

## Características Clave

* *Edición de Texto Rico:* Toolbar interactiva de formato impulsada por Quill.js (títulos, negrita, cursiva, subrayado, tachado, colores, fondos, listas y bloques de código).
* *Colaboración Multiusuario Extrema:* Cursores flotantes dinámicos, personalizados y coloreados de forma aleatoria con alias de animales anónimos (ej: Lobo Anónimo, Gato Anónimo).
* *Autoguardado Inteligente e Indicador Visual:* Notificaciones en tiempo real del estado de persistencia en el encabezado (Guardando... / Guardado) mediante WebSockets directos.
* *Pantalla de Inicio Centralizada:* Panel de control de documentos recientes con tarjetas interactivas de previsualización que muestran títulos reales y tiempos de última edición en formato de fechas relativas (ej: "Hace un momento", "Hace 5 min", "Ayer").
* *Salas Dinámicas por URL:* Creación instantánea de salas con identificadores únicos únicos (`doc-1719283728`) al presionar "+ Nuevo documento" o digitando rutas personalizadas directas en la URL.
* *Exportación Universal:* Descarga en formato nativo PDF (paginado y vectorizado), Microsoft Word (.doc) y Texto sin formato (.txt) directamente desde la interfaz del editor.
* *Seguridad contra Corrupción de Datos:* Filtro activo a nivel de servidor que ignora paquetes binarios vacíos o dañados causados por desconexiones repentinas de los usuarios.
* *Port-Independence (Túnel-Ready):* Lógica del cliente libre de puertos rígidos, autodetectando la URL de navegación para funcionar sin modificaciones en servidores locales, túneles (Ngrok/LocalTunnel) o en producción en la nube.

---

## Tecnologías Utilizadas y Justificación

### Del Lado del Navegador (Cliente)
1. *Quill.js (v2.0.2):* Motor WYSIWYG de texto rico estructurado. Permite añadir selectores CSS personalizados de forma limpia y renderizar cursores flotantes de otros usuarios.
2. *Quill Cursors (v4.0.2):* Plugin para dibujar y animar cursores remotos con su respectiva etiqueta de nombre flotante.
3. *Yjs & y-quill:* Motor de sincronización colaborativo de alto rendimiento en memoria basado en CRDT (Conflict-free Replicated Data Types). Permite que los cambios se resuelvan de forma matemática descentralizada en el dispositivo de cada usuario, evitando los costosos servidores de cálculo centralizado que requiere la tecnología OT (Operational Transformation).
4. *y-websocket:* Conector cliente de red encargado de abrir canales bidireccionales persistentes de WebSockets hacia el backend y serializar el documento en paquetes binarios ultra-comprimidos.
5. *html2pdf.js:* Librería del lado del cliente que empaqueta y rasteriza el lienzo HTML de Quill para generar archivos PDF vectorizados listos para su descarga inmediata.

### Del Lado del Servidor (Backend)
6. *Node.js:* Entorno de ejecución asíncrono para JavaScript en tiempo de ejecución, ideal para aplicaciones de red con alta concurrencia por su modelo de E/S no bloqueante.
7. *Express.js:* Framework minimalista de Node.js utilizado para servir los archivos estáticos (`home.html`, `index.html`, etc.) y construir las rutas de las APIs REST.
8. *ws (WebSocket Server):* Servidor de WebSockets veloz y robusto para Node.js que maneja la persistencia de túneles abiertos y el ruteo de paquetes binarios de Yjs entre salas específicas.
9. *pg (Node-Postgres):* Controlador del cliente de base de datos PostgreSQL que implementa Pool de Conexiones, manteniendo canales autenticados abiertos y eliminando el costo de inicio de sesión en cada consulta SQL.
10. *y-postgresql (PostgresqlPersistence):* Adaptador oficial de base de datos para Yjs que traduce de forma automatizada las actualizaciones de estado binario del documento colaborativo en registros de PostgreSQL.
11. *lib0 / y-protocols:* Protocolo binario de sincronización encargado de reducir los mensajes de red a su mínima expresión en bytes para no consumir ancho de banda de internet.

---

## Estructura del Proyecto

```
tu-repositorio/
├── public/                 # Contenido estático servido al navegador
│   ├── home.html           # Pantalla principal (lista de documentos recientes)
│   ├── index.html          # Interfaz visual del editor colaborativo
│   ├── client.js           # Lógica del cliente, Quill, Yjs, cursores y descargas
│   └── styles.css          # Estilos de diseño (Hoja física, Header Sticky, responsive)
├── server/                 # Capa lógica del Backend (Node.js)
│   ├── db.js               # Conexión con PostgreSQL, Pool y ldb (Persistencia)
│   └── index.js            # Servidor Express, endpoints REST y WebSocket server
├── .gitignore              # Filtro de archivos para no subir a Git (node_modules, etc.)
├── package.json            # Metadatos del proyecto y listado de dependencias
├── README.md               # Este archivo de documentación técnica
└── schema.sql              # Estructura e instrucciones SQL de la base de datos
```
---

## Estructura de la Base de Datos (PostgreSQL)

El archivo schema.sql contiene las estructuras de tablas exactas y sus relaciones mediante claves foráneas para soportar tanto los documentos colaborativos como la base de un sistema de login:

```sql

-- Tabla que registra las credenciales y perfiles de los usuarios
CREATE TABLE IF NOT EXISTS usuarios (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    color_preferido VARCHAR(7),
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabla que almacena los documentos colaborativos persistentes
CREATE TABLE IF NOT EXISTS documentos (
    sala_id VARCHAR(100) PRIMARY KEY,
    titulo VARCHAR(255) DEFAULT 'Documento sin título',
    contenido_text TEXT,
    contenido_yjs BYTEA,
    creado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```
---

## Configuración e Instalación del Proyecto

### 1. Clonar el repositorio y entrar

````bash
git clone https://github.com/Santherss/documento_colaborativo-.git
cd documento_colaborativo-
````

### 2. Instalar dependencias
Instala todas las librerías necesarias del servidor de forma automatizada (creará la carpeta `node_modules`):

```bash
npm install
```

### 3. Ejecutar el esquema en PostgreSQL
1. Abre tu administrador visual de PostgreSQL (como pgAdmin).
2. Crea una base de datos nueva llamada Doc.
3. Abre una pestaña de consultas SQL ("Query Tool"), copia el contenido de schema.sql, pégalo y haz clic en Ejecutar (Play / rayo).

### 4. Configurar credenciales locales
Abre el archivo server/db.js y edita tu cadena de conexión local en la línea 4 con tu usuario y contraseña de PostgreSQL:
```javascript
const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:TU_CONTRASEÑA@localhost:5432/Doc';
```

## Cómo Ejecutar la Aplicación

### Ejecución Local
Enciende el servidor asíncrono Node.js ejecutando en tu consola:
```bash
node server/index.js
```

Abre tu navegador e ingresa a:
http://localhost:3000

### Ejecución Externa (Conexión desde fuera de tu Wi-Fi)
Si quieres que personas en otras casas o dispositivos con datos móviles editen contigo en tiempo real, puedes abrir un túnel seguro con LocalTunnel:

1. Mantén tu servidor Node corriendo.
2. Abre otra terminal de Git Bash y ejecuta:
   ```bash
   npx localtunnel --port 3000
   ```
   
3. Copia el enlace HTTPS seguro que te aroje la consola (ej. `https://gatos-corren.loca.lt`) y compártelo. La aplicación redirigirá los puertos WebSocket dinámicamente y la sincronización colaborativa funcionará en todo el mundo.

---

## Ingeniería de Software: Desafíos Técnicos Resueltos

* *Desafío 1 (Saturación de Base de Datos):* Evitamos colapsar PostgreSQL con cientos de escrituras repetitivas al teclear rápido mediante un controlador asíncrono con temporizador Debounce, consolidando cambios tras un segundo de inactividad de los usuarios.
* *Desafío 2 (Tolerancia a Desconexiones):* Protegimos la integridad de la base de datos contra desconexiones imprevistas mediante un Filtro de Seguridad por Byte-length (`byteLength <= 2`) en la capa de persistencia del backend, ignorando paquetes binarios corruptos o vacíos que pudieran borrar el documento.
* *Desafío 3 (Condiciones de Carrera en Arranque):* Solucionamos la creación de instancias duplicadas en la RAM del servidor ante cargas simultáneas de la base de datos usando un Mapa de Promesas de Carga (`loadingDocs`), asegurando un único hilo lógico por sala en todo momento.
* *Desafío 4 (Conflicto de Enrutamiento de Recursos):* Corregimos la ruta del index predeterminada de Express utilizando la configuración de static middleware `{ index: false }`, permitiendo que la página de inicio y el editor compartan el enrutamiento de forma limpia.
* *Desafío 5 (Independencia de Puertos en Clientes):* Diseñamos un cliente libre de referencias de puertos estrictos (`window.location.port`), de modo que el sistema adapta la conexión de WebSockets automáticamente entre HTTP (puerto local `3000`) y HTTPS (puertos públicos 80/443) de forma inteligente.
