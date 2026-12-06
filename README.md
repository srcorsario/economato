# Economato · Pedidos internos

Aplicación web para que cada departamento del club prepare su pedido de economato y para que
economato reciba, imprima y resuma los pedidos del día.

Sustituye la hoja de Excel `HOJA PEDIDOS TODOS DEPART.xlsx` por una aplicación en la que:

- cada departamento entra con su usuario y solo ve su propio pedido;
- cada pedido indica **quién lo realiza** (o «Sin especificar»), aunque se acceda con la contraseña
  del departamento;
- las cantidades se indican **por cajas y por unidades**;
- solo se guardan los artículos a los que se ha añadido cantidad;
- se pueden **añadir artículos que no estén en la lista**, solo para ese pedido;
- se mantienen las **categorías** de cada departamento;
- economato imprime la **hoja del día** con los artículos pedidos y una columna `SERVIDO` en blanco;
- al final de mes hay un **sumatorio** de todo lo pedido, con exportación a CSV.

El Excel original no se modifica: se utilizó únicamente para generar el catálogo inicial.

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

## Puesta en marcha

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
- icono e instalación como acceso directo (Safari: *Compartir → Añadir a pantalla de inicio*).

La tablet solo muestra el pedido de su departamento. Economato trabaja desde el ordenador con las
vistas **Día**, **Resumen** y **Catálogo**, que mantienen el diseño de escritorio.

### Economato

- **Día**: pedidos de todos los departamentos para la fecha elegida, con filtro por departamento.
  Cada pedido se puede imprimir por separado o todos juntos.
- **Resumen**: sumatorio del mes por departamento y por artículo, con número de veces que se ha
  pedido cada referencia. Se puede descargar en CSV (abre directamente en Excel) o imprimir.
- **Catálogo**: alta, edición, ocultación y borrado de artículos y categorías, y gestión de usuarios
  y contraseñas.

### Impresión

La hoja de pedido se genera en formato **A4** pensado para imprimir:

- una página por departamento cuando se imprimen todos;
- si un pedido ocupa varias hojas, la cabecera con el departamento, la fecha y las columnas
  **se repite en cada página**;
- las categorías se mantienen como filas de sección;
- solo aparecen los artículos con cantidad;
- los artículos manuales aparecen bajo la sección «Añadidos manualmente»;
- la cabecera incluye **quién realiza el pedido**;
- columnas `Producto`, `Cajas`, `Uds` y `Servido` (esta última en blanco para anotar a mano lo
  servido); el stock teórico no se imprime, queda solo en la pantalla del departamento;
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
| Roland Garros | 244 | 11 |
| Club House | 114 | 1 |
| Desayunos | 29 | 1 |
| Wimbledon | 129 | 8 |
| Eventos | 0 | — |

Los artículos nuevos se añaden desde **Catálogo → Artículos → Nuevo artículo**. Las categorías se
gestionan en la pestaña **Categorías**; al borrar una categoría, sus artículos pasan a «Sin
categoría» (se muestran bajo «General»).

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

---

## Publicar en GitHub

El repositorio ya está preparado: `data/db.json`, las copias y los archivos temporales están en
`.gitignore`.

```bash
git init
git add .
git commit -m "Pedidos de economato"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/economato-pedidos.git
git push -u origin main
```

No hay que subir la base de datos real ni las contraseñas: los usuarios se crean con las
contraseñas por defecto al arrancar por primera vez, y se cambian desde la aplicación.

El commit inicial de este repositorio se ha creado con una identidad genérica
(`Economato <economato@local>`). Antes de publicar, ajusta la tuya para que GitHub te atribuya los
commits:

```bash
git config user.name "Tu nombre"
git config user.email "tu@email"
git commit --amend --reset-author --no-edit
```

---

## Despliegue

La aplicación es un único proceso Node sin dependencias. Necesita un **disco persistente** para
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
├── server.js                  Servidor HTTP (estático, API e impresión)
├── src/
│   ├── api.js                 Endpoints JSON
│   ├── auth.js                Sesiones y contraseñas (scrypt)
│   ├── db.js                  Persistencia JSON y copias diarias
│   ├── print.js               Hojas A4 imprimibles
│   ├── resumen.js             Agregación mensual
│   └── util.js                Utilidades y formato
├── public/
│   ├── index.html             Aplicación (SPA)
│   ├── login.html
│   ├── manifest.webmanifest   Icono e instalación en tablet
│   ├── css/app.css
│   └── js/                    app, api, ui, login y print
├── data/seed.json             Catálogo inicial (612 artículos)
├── herramientas/
│   ├── generar_seed.py        Regenera el catálogo desde el Excel
│   └── resetear-password.mjs  Restablece contraseñas por consola
├── tests/api.test.mjs         Pruebas de integración (servidor aislado)
├── Dockerfile
└── iniciar.bat
```

---

## Pruebas

```bash
node tests/api.test.mjs
```

(o `npm test`, si la política de PowerShell lo permite).

Arranca un servidor aislado con un directorio temporal y un puerto aleatorio, ejecuta 78
comprobaciones (login, permisos, guardado, impresión, resumen, CSV, catálogo, usuarios y estáticos)
y lo apaga al terminar.

---

## Notas y decisiones

- **Stock teórico**: es un texto libre tomado del Excel (`2 CAJAS`, `6 BOTELLAS`, `1 PACK`…). En
  Roland Garros algunos valores venían como `2   3`; se interpretan como mínimo–máximo y se muestran
  `2 – 3`.
- **Cajas y unidades**: no se convierte entre ambas; se suman por separado, tal y como se pidió.
  Cada línea del pedido guarda `cajas` y `unidades`.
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
departamentos, unidades por caja con conversión automática, exportación a XLSX y avisos por correo.

---

## Seguridad

- Contraseñas con `scrypt` y sal aleatoria; nunca se guardan en claro.
- Sesiones con cookie `HttpOnly`, `SameSite=Lax` y caducidad de 12 horas.
- Límite de intentos de login por usuario/IP.
- Permisos por rol: cada departamento solo puede leer, guardar e imprimir su pedido.
- Cabeceras `Content-Security-Policy`, `X-Frame-Options` y `X-Content-Type-Options`.
- Pensada para uso interno en la red del club o detrás de HTTPS. Si se publica en Internet, cambia
  las contraseñas por defecto y activa `COOKIE_SECURE=1`.
