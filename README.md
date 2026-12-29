# Banco NFC

Banco electrónico para jugar Monopoly con el tablero físico: un celular Android hace de lector y cada jugador usa una tarjeta NFC (NTAG213/215/216).

## Requisitos

- Android con NFC encendido y Chrome.
- La página abierta por HTTPS (Chrome no permite NFC sin eso).

## Publicar

En GitHub: **Settings → Pages → Deploy from a branch**, elige la rama y la carpeta `/ (root)`. Abre la dirección en Chrome y usa **Agregar a la pantalla principal**. Después de la primera visita funciona sin internet.

## Uso

1. Activa la lectura de tarjetas y acércalas de a una: se asignan a los jugadores en orden.
2. Elige el saldo inicial y el cobro por la Salida, y empieza.
3. Escribe el monto, elige la operación y acerca la tarjeta. En **Transferir**, primero la de quien paga y luego la de quien cobra.
4. Sin operación elegida, acercar una tarjeta muestra su saldo.

Si falta una tarjeta, se puede elegir al jugador en la pantalla. La partida se guarda en el celular. La app solo lee el número de serie de las tarjetas; no escribe en ellas.

## Desarrollo

`npm start` sirve la app en `http://localhost:8080` y `npm test` prueba la lógica del banco. No hay dependencias.

La tipografía es Onest (licencia OFL, en `fonts/LICENSE`).
