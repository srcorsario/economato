# Economato · Pedidos internos

Aplicación web para que cada departamento del club prepare su pedido de economato y para que
economato reciba, imprima y resuma los pedidos del día.

Sustituye la hoja de Excel `HOJA PEDIDOS TODOS DEPART.xlsx` por una aplicación en la que:

- cada departamento entra con su usuario y solo ve su propio pedido;
- cada pedido indica **quién lo realiza** (o «Sin especificar»), aunque se acceda con la contraseña
  del departamento;
- las cantidades se indican **por cajas, paquetes y unidades**;
- solo se guardan los artículos a los que se ha añadido cantidad;
- se pueden **añadir artículos que no estén en la lista**, solo para ese pedido;
- cada artículo puede llevar una **nota** para ese pedido, y el pedido puede llevar **Notas para
  economato** al final;
- se mantienen las **categorías** de cada departamento;
- economato imprime la **hoja del día** con los artículos pedidos y una columna `SERVIDO` en blanco;
- al final de mes hay un **sumatorio** de todo lo pedido, con exportación a CSV.

El Excel original no se modifica: se utilizó únicamente para generar el catálogo inicial.

Hay dos formas de usarla:

- **GitHub Pages (sin servidor)**: la web se publica en GitHub Pages y guarda los datos como JSON en
  un repositorio privado de GitHub. Es la versión pensada para el club.
- **Local con Node**: la app se ejecuta en un ordenador con Node y guarda los datos en
  `data/db.json`. Sirve como versión de desarrollo o para trabajar sin Internet.

---

## Capturas

![Pedido desde una tablet](docs/tablet.png)

![Pedidos del día en economato](docs/dia.png)

![Resumen mensual](docs/resumen.png)

![Hoja de pedido imprimible](docs/hoja-pedido.png)

<details>
<summary>Vista en móvil</summary>

![Pedido en móvil](docs/movil.png)

</details>

---

## Uso en GitHub Pages (sin servidor)

La versión de Pages es estática: no ejecuta `server.js`. Lee y escribe los datos directamente en
GitHub mediante la API, usando una clave guardada **solo en cada navegador**.

### 1. Repositorio privado de datos

Crea un repositorio **privado** llamado `economato-data` en la misma cuenta (`srcorsario`). Puede
estar vacío: la primera conexión crea dentro:

```
catalog.json                       Catálogo de departamentos, categorías y artículos
users.json                         Usuarios y contraseñas cifradas
orders/2026-12/cafeteria.json      Pedidos de cafetería de diciembre
orders/2026-12/roland-garros.json  ...
```

Los pedidos se guardan por departamento y mes, así dos personas no se pisan al guardar.

### 2. API key

Crea una **fine-grained personal access token**:

- acceso solo al repositorio `economato-data`;
- permiso **Contents: Read and write**;
- **Metadata: Read-only** (obligatorio);
- caducidad recomendada: 90 días.

La clave **no se escribe en el repositorio**. Se pega una vez en cada tablet/ordenador y se guarda
en el `localStorage` de ese navegador. Si se pierde una tablet, se revoca la clave desde GitHub y se
configura otra.

### 3. Publicar la web

El repositorio `economato` ya contiene la web en la carpeta `github/`. En GitHub:

1. **Settings → Pages**.
2. Source: **Deploy from a branch**.
3. Branch: **main** y carpeta **/ (root)**.
4. Guarda.

El archivo `index.html` de la raíz redirige a la aplicación:

```
https://srcorsario.github.io/economato/  →  https://srcorsario.github.io/economato/github/
```

### 4. Configurar cada dispositivo

1. Abre `https://srcorsario.github.io/economato/`.
2. En la pantalla **Conectar con GitHub**:
   - Repositorio: `srcorsario/economato-data`
   - Rama: dejar vacío (usa la rama por defecto)
   - Clave: pega la API key
3. Pulsa **Conectar**. La primera vez crea `catalog.json` y `users.json` con los 612 artículos y
   los usuarios por defecto.
4. Entra con el usuario del departamento.

En cada tablet hay que repetir solo los pasos 1, 2 y 3. La sesión y la clave quedan guardadas en ese
navegador. El botón **Cambiar conexión de GitHub** permite sustituir la clave o el repositorio.

Los usuarios y contraseñas por defecto son los mismos de la tabla de más abajo. Cámbialos desde
**Catálogo → Usuarios** en cuanto esté configurado.

### 5. Seguridad

- La web es pública, pero **los datos están en un repositorio privado**.
- La clave tiene permiso de escritura sobre los datos y se guarda en el navegador: es una llave
  maestra de ese dispositivo. No la compartas ni la subas al repositorio.
- El login se comprueba en el navegador. Es adecuado para un club con dispositivos controlados, no
  para Internet abierta con usuarios desconocidos.
- Si caduca la clave, la app avisa; hay que generar otra y pulsar **Cambiar conexión de GitHub**.

---

## Puesta en marcha en local (modo Node)

Requisitos: **Node.js 20 o superior** (probado con Node 22 y 26). No hay dependencias que instalar.

```bash
node server.js
```

También se puede usar `npm start`, que ejecuta exactamente lo mismo.

Después abre <http://localhost:3000>.

En Windows también se puede hacer doble clic en **`iniciar.bat`**, que arranca el servidor y abre
el navegador.

El servidor escucha por defecto en `0.0.0.0:3000`, así que los móviles y tablets de la misma red
pueden entrar usando la IP del ordenador, por ejemplo `http://192.168.1.40:3000` (la dirección
aparece en la consola al arrancar).

Variables de entorno disponibles:

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP |
| `HOST` | `0.0.0.0` | Interfaz de escucha |
| `DATA_DIR` | `./data` | Carpeta donde se guardan `db.json` y las copias |
| `COOKIE_SECURE` | `0` | Poner `1` cuando se sirva por HTTPS |

```bash
PORT=8080 DATA_DIR=/var/economato node server.js
```

---

## Usuarios iniciales

| Usuario | Contraseña | Acceso |
| --- | --- | --- |
| `economato` | `economato2026` | Economato: todos los pedidos, resumen y catálogo |
| `cafeteria` | `cafeteria2026` | Cafetería |
| `rolandgarros` | `rolandgarros2026` | Roland Garros |
| `clubhouse` | `clubhouse2026` | Club House |
| `desayunos` | `desayunos2026` | Desayunos |
| `wimbledon` | `wimbledon2026` | Wimbledon |
| `eventos` | `eventos2026` | Eventos |

> **Cambia estas contraseñas el primer día.** Se hace desde **Catálogo → Usuarios**, entrando con
> el usuario `economato`.

Si se pierde la contraseña del único usuario de economato, se puede restablecer desde consola:

```bash
node herramientas/resetear-password.mjs economato nuevaContraseña
```

---

## Uso diario

### Departamento

1. Entrar con el usuario del departamento.
2. Escribir en **Realizado por** el nombre de la persona que prepara el pedido. Se recuerda para la
   próxima vez. Si se deja vacío, la aplicación pide confirmación y el pedido se guarda igualmente,
   marcado como «Sin especificar».
3. Elegir el día (por defecto, hoy).
4. Buscar el artículo y añadir **cajas** y/o **unidades** con los botones `−` / `+` o escribiendo
   la cantidad.
5. Si falta algún artículo, pulsar **Añadir artículo**, escribir su nombre y las cajas/unidades.
   Se añade al pedido bajo «Añadidos manualmente» sin modificar el catálogo.
6. Pulsar **Guardar pedido**.

Solo se almacenan las líneas con cantidad. Si más adelante se pone una cantidad a cero, el artículo
desaparece del pedido al guardar. El **stock teórico** se muestra únicamente en la pantalla del
departamento, como orientación para decidir la cantidad; no se imprime en la hoja de economato.

Los artículos manuales son solo para ese pedido. Si se repiten habitualmente, conviene darlos de
alta en **Catálogo → Artículos** para que aparezcan siempre en la lista.

### Uso en tablet

La pantalla de pedido está preparada para hacerse desde una tablet:

- botones `−` / `+` de 40 px y 44 px de alto, pensados para el dedo;
- campos de cantidad de 17 px, para que iOS no haga zoom al tocarlos;
- al tocar una cantidad se selecciona, de modo que se puede escribir encima directamente;
- barra **Guardar pedido** fija abajo, siempre accesible;
- navegación, buscador y selector de fecha adaptados a pantallas táctiles;
- en horizontal la cabecera se compacta para dejar más sitio a la lista;
- en móvil los controles de cantidad y la barra de guardado se reducen para no tapar la lista;
- **nota por artículo**: botón **Nota** en cada artículo; solo se guarda si se escribe algo;
- **Notas para economato** al final del pedido, opcionales;
- **Pedidos guardados de este mes**: lista desplegable con la fecha y los totales de cada pedido,
  para abrir y revisar cualquiera de ellos;
- **calendario de pedidos**: marca en verde las noches en que se puede pedir y en rojo las que no
  (viernes, sábados, festivos…), con la nota que haya puesto economato;
- **Guardar cambios** para corregir un pedido ya guardado y **Eliminar pedido** para borrarlo;
- icono e instalación como acceso directo (Safari: *Compartir → Añadir a pantalla de inicio*).

La tablet solo muestra el pedido de su departamento. Economato trabaja desde el ordenador con las
vistas **Día**, **Resumen** y **Catálogo**, que mantienen el diseño de escritorio.

### Economato

- **Día**: pedidos de todos los departamentos para la fecha elegida, con filtro por departamento.
  Incluye un **calendario del mes** que marca con color y un punto los días que tienen pedido; al
  pulsar un día se abre. Cada pedido se puede imprimir por separado o todos juntos.
- **Resumen**: sumatorio del mes por departamento y por artículo, con número de veces que se ha
  pedido cada referencia. Incluye la tabla **Pedidos guardados** con la fecha, quién lo hizo,
  artículos, cajas, paquetes, unidades y notas; cada fila se puede abrir con **Ver**. Se puede
  descargar en CSV (abre directamente en Excel) o imprimir.
- **Catálogo**: alta, edición, ocultación y borrado de artículos y categorías, y gestión de usuarios
  y contraseñas.
- **Calendario**: economato marca los festivos, puentes y días especiales. Por defecto trabaja de
  lunes a viernes; se puede indicar que un día festivo sí hay servicio y añadir una nota. Los
  departamentos ven el calendario y no pueden guardar pedidos en días cerrados.

### Impresión

La hoja de pedido se genera en formato **A4** pensado para imprimir:

- una página por departamento cuando se imprimen todos;
- si un pedido ocupa varias hojas, la cabecera con el departamento, la fecha y las columnas
  **se repite en cada página**;
- las categorías se mantienen como filas de sección;
- solo aparecen los artículos con cantidad;
- los artículos manuales aparecen bajo la sección «Añadidos manualmente»;
- las notas de cada artículo aparecen en pequeño bajo su nombre, y las **Notas para economato**
  al final de la hoja;
- la cabecera incluye **quién realiza el pedido**;
- columnas `Producto`, `Cajas`, `Paq.`, `Uds`, `Total uds` y `Servido` (esta última en blanco para
  anotar a mano lo servido); el total calcula cajas, paquetes y unidades (por ejemplo, 2 cajas de
  vino de 6 botellas = 12 uds, o 1 caja + 2 paquetes de 25 + 3 uds = 153 uds); el stock teórico no
  se imprime, queda solo en la pantalla del departamento;
- botón **Imprimir** que abre directamente el diálogo de impresión del navegador.

El resumen mensual también se imprime en A4, con una tabla por departamento; el nombre del
departamento aparece en la cabecera de todas las páginas de su tabla.

En el diálogo de impresión elige papel **A4**, escala **100 %**, márgenes **Predeterminado** (o
«Ninguno»: la hoja ya reserva 11 mm a cada lado) y activa **«Gráficos de fondo»** si quieres conservar
las bandas de color de las categorías. Desactiva «Encabezados y pies de página» del navegador: la hoja
ya lleva su propia cabecera y así se aprovecha todo el papel.

---

## Catálogo

El catálogo inicial se generó a partir de las pestañas del Excel:

| Departamento | Artículos | Categorías |
| --- | ---: | ---: |
| Cafetería | 96 | — (se agrupan en «General») |
| Roland Garros | 244 | 14 |
| Club House | 114 | 1 |
| Desayunos | 29 | 1 |
| Wimbledon | 129 | 11 |
| Eventos | 0 | — |

Los artículos nuevos se añaden desde **Catálogo → Artículos → Nuevo artículo**. Cada artículo tiene:

- **Unidades por caja**: por ejemplo 6 en el vino, 24 en refrescos o 6 en un fardo de papel. Permite
  calcular el total real de unidades.
- **Unidades por paquete**: sin paquetes, 25, 50 o 100 unidades. Sirve para artículos que se piden
  por paquetes aunque vengan dentro de una caja.
- **Se pide por**: «Cajas, paquetes y unidades», «Solo cajas», «Solo paquetes» o «Solo unidades».
  Para un pincel o unas tijeras se elige «Solo unidades».
- **Stock teórico** y **categoría**.

Las categorías se gestionan en la pestaña **Categorías** y tienen un **color** para diferenciar los
bloques: los vinos de Roland Garros y Wimbledon se separan en tintos, blancos, rosados y cavas, cada
uno con su color. Al borrar una categoría, sus artículos pasan a «Sin categoría» (se muestran bajo
«General»).

Al abrir una instalación que ya tenía datos, el catálogo se actualiza automáticamente: añade los
colores, separa los vinos y rellena los formatos de caja que falten. Los pedidos guardados no se
modifican.

Los **formatos preparados en Roland Garros** (unidades por caja, unidades por paquete y modo de
pedido) se copian una vez a los artículos con el mismo nombre del resto de departamentos.

En **Roland Garros**, los productos repetidos en varios almacenes (por ejemplo «Refrescos nevera
stock» y «Mini almacén ascensor») se suman automáticamente: aunque se pidan en filas distintas, en
economato, la impresión, el resumen y el CSV aparecen como una sola línea con el total.

### Calendario de pedidos

Por defecto economato trabaja de **lunes a viernes** y los departamentos pueden pedir **de domingo a
jueves por la noche** (para el día siguiente). El viernes y el sábado no se puede pedir.

En **Catálogo → Calendario**, economato puede marcar cualquier fecha como:

- **Trabaja** (por ejemplo, un festivo o puente con servicio).
- **No trabaja** (festivo normal).
- Con una **nota** que verán los departamentos.

La línea de tiempo del departamento marca en verde las noches en que se puede pedir y en rojo las
que no. Si un día cerrado tiene nota, aparece debajo del calendario. El servidor rechaza guardar un
pedido en una noche no disponible; para corregir o borrar un pedido antiguo se puede usar
**Eliminar pedido**.

---

### Unificar nombres

En **Catálogo → Unificar** hay una herramienta temporal que propone grupos de artículos con nombres
parecidos. Para cada grupo:

1. Desmarca los artículos que no sean el mismo producto.
2. Escribe el nombre definitivo.
3. Pulsa **Aplicar nombre a los seleccionados**.

Al aplicar se vuelven a copiar los formatos de Roland Garros para los nombres afectados. Los pedidos
ya guardados conservan el nombre con el que se hicieron; los nuevos usan el nombre unificado.

Si al revisar un grupo compruebas que **son productos diferentes**, pulsa **Mantener las diferentes
variantes**. El grupo deja de proponerse. Desde el aviso superior puedes **volver a mostrar las
variantes mantenidas** si quieres revisarlas otra vez.

También se aplican una vez correcciones muy claras de ortografía o formato (`STELA ARTOIS`,
`LECHE DE ALMENDRAS`, `TONICA SWEEPES`, `VASOS CARTON 0,50`…). Las dudas se dejan para la pestaña
**Unificar**.

Ocultar un artículo lo retira del catálogo sin borrarlo. Si ya formaba parte de un pedido guardado,
ese pedido lo conserva y el departamento lo sigue viendo en el grupo **«Otros (descatalogados)»**
hasta que lo retire.

---

## Datos, copias y catálogo inicial

- `data/seed.json`: catálogo inicial generado desde el Excel. Se usa solo la primera vez.
- `data/db.json`: base de datos real (catálogo, usuarios y pedidos). **No se sube a GitHub**.
- `data/backups/db-AAAA-MM-DD.json`: copia automática diaria; se conservan las últimas 90.
- La escritura de `db.json` es atómica (archivo temporal + renombrado) para evitar corrupciones.

Para empezar de cero (borra pedidos, usuarios y cambios de catálogo):

```bash
# parar el servidor, después:
rm data/db.json          # Windows: del data\db.json
npm start
```

Para regenerar el catálogo desde el Excel (requiere Python 3 y `openpyxl`):

```bash
python herramientas/generar_seed.py "C:\ruta\HOJA PEDIDOS TODOS DEPART.xlsx"
```

Esto reescribe `data/seed.json`; hay que borrar `data/db.json` para que se vuelva a crear con él.
Después ejecuta `node herramientas/migrar_seeds.mjs` para añadir colores, separar los vinos y aplicar
los formatos de caja.

---

## Publicar en GitHub

El repositorio ya está preparado: `data/db.json`, las copias y los archivos temporales están en
`.gitignore`.

```bash
git add .
git commit -m "Versión GitHub Pages y mejoras"
git push -u origin main
```

Al subir, GitHub Pages publica el repositorio. El `index.html` de la raíz redirige a `github/`, que
es la aplicación estática. Comprueba en **Settings → Pages** que la fuente sea **main / (root)**.

No hay que subir la base de datos real ni las contraseñas del modo local: los usuarios de GitHub se
crean con las contraseñas por defecto al configurar la app y se cambian desde la aplicación.

El commit inicial de este repositorio se ha creado con una identidad genérica
(`Economato <economato@local>`). Antes de publicar, ajusta la tuya para que GitHub te atribuya los
commits:

```bash
git config user.name "Tu nombre"
git config user.email "tu@email"
git commit --amend --reset-author --no-edit
```

---

## Despliegue del modo local (Node)

La versión local es un único proceso Node sin dependencias. Necesita un **disco persistente** para
`data/` (o `DATA_DIR`), porque guarda los pedidos en un fichero JSON.

### Docker

```bash
docker build -t economato .
docker run -d --name economato -p 3000:3000 -v economato-data:/data economato
```

El volumen `economato-data` conserva la base de datos y las copias entre reinicios.

### Render, Railway, VPS…

- Comando de arranque: `node server.js`.
- Variables: `DATA_DIR` apuntando al disco persistente, `COOKIE_SECURE=1` si hay HTTPS.
- Un solo proceso/instancia (el almacenamiento es un fichero JSON, no una base de datos
  compartida).
- Detrás de HTTPS, activar `COOKIE_SECURE=1`.

Las sesiones se guardan en memoria: al reiniciar el servidor hay que volver a entrar.

---

## Estructura del proyecto

```
economato-app/
├── index.html                 Redirección a la app de GitHub Pages
├── github/                    Versión estática para GitHub Pages
│   ├── index.html             Aplicación
│   ├── login.html             Conexión con GitHub y login
│   ├── print.html             Hojas A4 en el navegador
│   ├── css/                   Estilos de pantalla e impresión
│   ├── js/                    store, api, app, ui, login, print-page, catálogo y calendario
│   ├── data/seed.json         Catálogo y usuarios iniciales (PBKDF2)
│   └── tests/store.test.mjs   Pruebas con una API de GitHub simulada
├── server.js                  Servidor HTTP del modo local
├── src/
│   ├── api.js                 Endpoints JSON
│   ├── auth.js                Sesiones y contraseñas (scrypt)
│   ├── calendario.js          Días de servicio y excepciones
│   ├── catalogo.js            Colores, vinos y formatos de caja
│   ├── db.js                  Persistencia JSON y copias diarias
│   ├── print.js               Hojas A4 imprimibles
│   ├── resumen.js             Agregación mensual
│   └── util.js                Utilidades y formato
├── public/
│   ├── index.html             Aplicación del modo local
│   ├── login.html
│   ├── manifest.webmanifest
│   ├── css/app.css
│   └── js/                    app, api, ui, login, print y calendario
├── data/seed.json             Catálogo inicial del modo local (612 artículos)
├── herramientas/
│   ├── generar_seed.py        Regenera el catálogo desde el Excel
│   ├── migrar_seeds.mjs       Aplica colores/vinos/formatos a los seed
│   └── resetear-password.mjs  Restablece contraseñas por consola
├── tests/api.test.mjs         Pruebas del servidor local
├── Dockerfile
└── iniciar.bat
```

---

## Pruebas

Modo local (servidor aislado, 78 comprobaciones):

```bash
node tests/api.test.mjs
```

Modo GitHub (API simulada, 39 comprobaciones):

```bash
node github/tests/store.test.mjs
```

También se pueden ejecutar con `npm test` o `npm run test:github`, si la política de PowerShell lo
permite.

---

## Notas y decisiones

- **Stock teórico**: es un texto libre tomado del Excel (`2 CAJAS`, `6 BOTELLAS`, `1 PACK`…). En
  Roland Garros algunos valores venían como `2   3`; se interpretan como mínimo–máximo y se muestran
  `2 – 3`.
- **Cajas, paquetes y unidades**: se suman por separado y el total de unidades aplica el formato de
  cada artículo (caja × unidades/caja + paquete × unidades/paquete + unidades sueltas). Cada línea
  del pedido guarda `cajas`, `paquetes` y `unidades`.
- **Categorías**: se conservan las del Excel. Los artículos sin categoría se agrupan bajo
  «General»; la hoja impresa omite esa cabecera.
- **Eventos**: la pestaña existía en el Excel pero no tenía artículos; se puede llenar desde el
  catálogo.
- **Traspaso entre departamentos**: la hoja `TRASPASO ENTRE DEPARTAMENTOS` no se ha implementado
  porque el encargo era el pedido a economato. Queda como posible mejora.
- Los pedidos guardan una **copia del nombre, categoría y stock** del artículo en el momento de
  guardar. Cambiar el catálogo después no altera los pedidos históricos.
- No hay envío de correos ni notificaciones: economato ve los pedidos en cuanto se guardan.

Posibles mejoras futuras: importar artículos nuevos directamente desde Excel, traspasos entre
departamentos, exportación a XLSX y avisos por correo.

---

## Seguridad

### Modo local (Node)

- Contraseñas con `scrypt` y sal aleatoria; nunca se guardan en claro.
- Sesiones con cookie `HttpOnly`, `SameSite=Lax` y caducidad de 12 horas.
- Límite de intentos de login por usuario/IP.
- Permisos por rol: cada departamento solo puede leer, guardar e imprimir su pedido.
- Cabeceras `Content-Security-Policy`, `X-Frame-Options` y `X-Content-Type-Options`.
- Pensada para uso interno en la red del club o detrás de HTTPS. Si se publica en Internet, cambia
  las contraseñas por defecto y activa `COOKIE_SECURE=1`.

### Modo GitHub Pages

- Los datos están en un repositorio **privado**; la web pública no los expone.
- La API key se guarda solo en el navegador de cada dispositivo; **nunca** en el repositorio.
- Contraseñas con PBKDF2-SHA256 y sal aleatoria.
- HTTPS obligatorio (GitHub Pages lo proporciona).
- El login se valida en el navegador: es una barrera de uso, no una seguridad fuerte frente a alguien
  que tenga la API key de un dispositivo. Si se pierde una tablet, revoca la clave en GitHub.
- Para uso interno del club con dispositivos controlados.


