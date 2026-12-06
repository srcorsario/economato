"""Genera data/seed.json a partir de la hoja de pedidos original.

Uso:
    python generar_seed.py "C:\\ruta\\HOJA PEDIDOS TODOS DEPART.xlsx"

Solo se ejecuta la primera vez (o para regenerar el catalogo desde cero).
"""
import hashlib
import json
import os
import re
import sys
import unicodedata

import openpyxl

SRC = sys.argv[1] if len(sys.argv) > 1 else r"C:\Taller\taller\Economato\HOJA PEDIDOS TODOS DEPART.xlsx"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "seed.json")

DEPARTAMENTOS = [
    # id, nombre, hoja, fila inicial, categoria inicial (texto), usuario, password
    ("cafeteria", "Cafetería", "PEDIDO CAFETERIA", 4, None, "cafeteria", "cafeteria2026"),
    ("roland-garros", "Roland Garros", "PEDIDO RG", 3, "VINOTECA/NEVERA", "rolandgarros", "rolandgarros2026"),
    ("club-house", "Club House", "PEDIDO CLUB HOUSE", 4, None, "clubhouse", "clubhouse2026"),
    ("desayunos", "Desayunos", "DESAYUNOS", 4, None, "desayunos", "desayunos2026"),
    ("wimbledon", "Wimbledon", "PEDIDO WIMBLENDOM", 4, None, "wimbledon", "wimbledon2026"),
    ("eventos", "Eventos", "PEDIDO EVENTOS", 4, None, "eventos", "eventos2026"),
]

# Columnas de stock: en Club House no existe columna de stock teorico.
SIN_STOCK = {"club-house"}

UNIDADES = {
    "CAJA": "caja", "CAJAS": "caja", "CAJITA": "caja", "CAJITA": "caja",
    "BOTELLA": "botella", "BOTELLAS": "botella", "BOT": "botella",
    "PACK": "pack", "PACKS": "pack", "PAQUETE": "paquete", "PAQUETES": "paquete",
    "PAQ": "paquete", "KILO": "kg", "KILOS": "kg", "KG": "kg",
    "BOLSA": "bolsa", "BOLSAS": "bolsa", "BRICK": "brick", "BRICKS": "brick",
    "FARDO": "fardo", "FARDOS": "fardo", "ESTUCHE": "estuche", "ESTUCHES": "estuche",
    "ROLLO": "rollo", "ROLLOS": "rollo", "BOTE": "bote", "BOTES": "bote",
    "GARRAFA": "garrafa", "GARRAFAS": "garrafa", "UD": "ud", "UDS": "ud",
    "BARRIL": "barril", "BARRILES": "barril", "TUBO": "tubo", "TUBOS": "tubo",
    "SOBRE": "sobre", "SOBRES": "sobre", "LATA": "lata", "LATAS": "lata",
}


def limpiar(texto):
    if texto is None:
        return ""
    texto = str(texto).replace("\u00a0", " ")
    texto = re.sub(r"\s+", " ", texto).strip()
    return texto


def normalizar_stock(texto):
    texto = limpiar(texto)
    if not texto:
        return None
    # "2        3" en la hoja de RG son dos referencias (minimo / maximo)
    m = re.fullmatch(r"(\d+)\s+(\d+)", texto)
    if m:
        return f"{m.group(1)} – {m.group(2)}"
    # Erratas habituales de la hoja original
    texto = re.sub(r"^I\s+", "1 ", texto)
    texto = re.sub(r"^(\d+)\s*CAJKA$", r"\1 CAJA", texto, flags=re.I)
    texto = re.sub(r"^(\d+)\s*UD$", r"\1 UD", texto, flags=re.I)
    texto = re.sub(r"^(\d+)(CAJAS?|BOTELLAS?|PACKS?)$", r"\1 \2", texto, flags=re.I)
    return texto


def unidad_de_stock(texto):
    if not texto:
        return "ud"
    m = re.search(r"([A-ZÁÉÍÓÚÜÑ]+)\.?$", texto.upper())
    if not m:
        return "ud"
    return UNIDADES.get(m.group(1), "ud")


def hash_password(password):
    salt = os.urandom(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return f"scrypt$16384$8$1${salt.hex()}${dk.hex()}"


def main():
    wb = openpyxl.load_workbook(SRC, data_only=True)
    seed = {
        "version": 1,
        "generadoDesde": os.path.basename(SRC),
        "departments": [],
        "categories": [],
        "articles": [],
        "users": [],
    }
    resumen = []

    for orden, (dept_id, dept_nombre, hoja, fila_inicio, cat_inicial, usuario, password) in enumerate(DEPARTAMENTOS, start=1):
        ws = wb[hoja]
        seed["departments"].append({"id": dept_id, "name": dept_nombre, "order": orden})
        seed["users"].append({
            "id": f"user-{dept_id}",
            "username": usuario,
            "name": dept_nombre,
            "role": "department",
            "departmentId": dept_id,
            "passwordHash": hash_password(password),
        })

        categorias = []
        categoria_actual = None
        if cat_inicial:
            categoria_actual = {"id": f"cat-{dept_id}-0", "name": cat_inicial}
            categorias.append(categoria_actual)

        n_articulos = 0
        cat_orden = 0
        for row in range(fila_inicio, ws.max_row + 1):
            celda_a = ws.cell(row=row, column=1)
            nombre = limpiar(celda_a.value)
            if not nombre:
                continue

            es_cabecera = bool(celda_a.font and celda_a.font.bold)
            # Una cabecera de seccion es una fila en negrita sin articulo en la columna B
            # (STOCK TEORICO) o con una nota de seccion.
            stock_celda = ws.cell(row=row, column=2)
            stock = None if dept_id in SIN_STOCK else normalizar_stock(stock_celda.value)

            if es_cabecera and (stock is None or dept_id == "roland-garros"):
                nombre_cat = nombre
                if nombre_cat.upper() in {"PRODUCTO", "PEDIDO", "FORMATO", "SERVIDO", "STOCK TEÓRICO"}:
                    continue
                cat_orden += 1
                categoria_actual = {"id": f"cat-{dept_id}-{cat_orden}", "name": nombre_cat}
                categorias.append(categoria_actual)
                continue

            if nombre.upper() in {"PRODUCTO", "PEDIDO", "FORMATO", "SERVIDO", "STOCK TEÓRICO"}:
                continue

            n_articulos += 1
            seed["articles"].append({
                "id": f"art-{dept_id}-{row:03d}",
                "departmentId": dept_id,
                "categoryId": categoria_actual["id"] if categoria_actual else None,
                "name": nombre,
                "stockText": stock,
                "unidad": unidad_de_stock(stock),
                "order": n_articulos,
                "active": True,
            })

        for c in categorias:
            seed["categories"].append({
                "id": c["id"],
                "departmentId": dept_id,
                "name": c["name"],
                "order": len([x for x in seed["categories"] if x["departmentId"] == dept_id]) + 1,
            })
        resumen.append((dept_nombre, len(categorias), n_articulos))

    seed["users"].insert(0, {
        "id": "user-economato",
        "username": "economato",
        "name": "Economato",
        "role": "admin",
        "departmentId": None,
        "passwordHash": hash_password("economato2026"),
    })

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False, indent=1)
        f.write("\n")

    print(f"Escrito {os.path.abspath(OUT)}")
    for nombre, ncat, nart in resumen:
        print(f"  {nombre:<20} categorias={ncat:>2}  articulos={nart:>3}")
    print(f"  {'TOTAL':<20} categorias={len(seed['categories']):>2}  articulos={len(seed['articles']):>3}")


if __name__ == "__main__":
    main()
