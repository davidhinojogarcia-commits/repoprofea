# Portal de encargados: matriz final de validación del PR #298

Fecha de revisión: 27 de noviembre de 2026.

## Estado observado

- PR: [#298](https://github.com/davidhinojogarcia-commits/repoprofea/pull/298), abierto, en borrador y sin fusionar.
- Revisión de código observada: head `ff517d9555e28c63a88e1fa25028b6494e639329`; base `main` en `f54470a2ced36f016bd53d4f98cfdd0fb51074dd`.
- GitHub informa `mergeable: true`. Esto indica que no se detecta un bloqueo de fusión en ese instante; no acredita las pruebas funcionales ni la aprobación para producción.
- CI #2424 terminó correctamente. La ejecución de PR probó el merge temporal `0cb26c9f3e4d13dd4cdce9b43929a202cbe3d0c1` (head y base indicados arriba). Incluyó TypeScript, build, smoke de producción, regresiones automáticas del portal y pruebas de navegador Chromium/WebKit.
- La matriz documental añadida después de esa ejecución no modifica código ni SQL. La CI del SHA que resulte de este commit debe volver a quedar verde antes de decidir una fusión.
- No hay una revisión formal `APPROVE` registrada. El PR continúa en borrador y no tiene aprobación de producción.

## Evidencia confirmada

| Área | Confirmado | Límite de la evidencia |
| --- | --- | --- |
| CI | CI #2424: job de build, validación TypeScript, build de aplicación, smoke y pasos de regresión completados correctamente. | Resultado del merge temporal `0cb26c9`, no aprobación de producción. Tras el commit de esta matriz, exigir CI verde para la revisión candidata final. |
| Automatización de portal | La CI incluye smoke de recarga/firma del encargado, regresiones de interfaz móvil/tablet en Chromium y WebKit y regresiones automáticas de persistencia/caché. | Chromium/WebKit y tamaños de viewport no sustituyen el uso en iPhone, Android o iPad físicos. |
| Migración y permisos estructurales | El comentario técnico del 17/11 informa de una ejecución SQL dentro de `BEGIN … ROLLBACK` sobre un esquema PostgreSQL real, con comprobaciones del esquema privado, RLS y permisos directos. | Fue reversible; no acredita la aplicación persistente en una instancia aislada reconstruida con toda la cadena ni las llamadas REST/RPC con JWT y roles reales. No se ha aplicado permanentemente a producción. |
| Diseño offline | El código y las pruebas automatizadas cubren almacenamiento local cifrado, cola, reintentos y recuperación en los escenarios automatizados documentados. | Las pruebas con RPC simulado o emulación no acreditan permisos efectivos, concurrencia real entre dispositivos ni compatibilidad física completa. |

## Matriz de validaciones pendientes

| Orden | Control | Estado | Evidencia requerida para marcarlo como superado |
| --- | --- | --- | --- |
| 1 | **M1 · Migración aislada** | Pendiente; hay solo un ensayo reversible parcial. | Crear una instancia de pruebas aislada, reconstruir la cadena real de migraciones y aplicar de forma persistente la migración candidata. Sembrar datos sintéticos representativos antes del cambio; verificar esquema y funciones heredadas, firmas, PDF/hash, sustitución y conservación del original. Comprobar restauración de una copia antes del cambio. No usar producción como entorno de prueba. |
| 2 | **P1 · RLS y permisos efectivos** | Pendiente; las comprobaciones estructurales informadas no bastan. | Contra la instancia M1, probar REST/RPC con clave pública y JWT de dos encargados, supervisor propietario y otro usuario. Verificar token ausente, inválido o revocado; obra/propietario ajenos; lectura y resolución autorizadas; acceso directo a tablas y esquema privado. Cada intento no autorizado debe rechazarse y dejar la base sin mutaciones ni filtraciones. |
| 3 | **C1 · Concurrencia** | Pendiente. | Usar dos clientes independientes y la misma base aislada para escrituras solapadas de firmas y jornadas, incluidas las rutas online/offline pertinentes. Forzar pérdida de respuesta tras el commit; reintentar el mismo UUID y cuerpo y demostrar un único efecto/recibo. El mismo UUID con contenido distinto debe rechazarse. No debe haber pérdida, duplicado ni confirmación prematura; los cambios obsoletos deben producir conflicto visible. |
| 4 | **D1 · Dispositivos físicos** | Pendiente. | Ejecutar el flujo completo en iPhone/Safari, Android/Chrome e iPad/Safari, registrando modelo y versiones de sistema/navegador. Si se ofrece PWA en iPhone, incluirla instalada. Probar preparación y descarga con red, modo avión, bloqueo/cambio de app/cierre y reapertura, firma en cola, vuelta de conexión, confirmación única, revisión de supervisor, caducidad/desvinculación y cuota insuficiente sin falsa confirmación. |

## Dependencias

Orden operativo: **M1 → P1 → C1 y D1**.

M1 prepara la base aislada y su cadena real; P1 verifica los roles y permisos que usarán los flujos posteriores. C1 y D1 dependen de esa instancia y de permisos comprobados, pero son independientes entre sí y pueden ejecutarse en paralelo. Si una corrección cambia SQL, permisos, código o la base de integración, se repiten los controles afectados y la CI de la nueva revisión.

## Criterio exacto de fusión

La decisión será **NO-GO** mientras cualquiera de M1, P1, C1 o D1 esté pendiente, parcial, sin evidencia reproducible o ejecutado sobre una revisión distinta de la candidata final.

Solo se podrá pasar el PR a “Ready for review” y considerar su fusión cuando se cumplan conjuntamente estas condiciones:

1. M1, P1, C1 y D1 constan como **PASS** en esta matriz con fecha, SHA del código y de `main`, entorno, roles o dispositivos, resultado y evidencia reproducible. Los datos deben ser sintéticos y la evidencia debe omitir tokens, firmas, PDF y cuerpos privados.
2. La CI obligatoria está verde en la revisión candidata exacta integrada con la versión actual de `main`; el PR sigue abierto y GitHub lo informa fusionable. Si `main` avanza o cambia código, SQL, permisos o entorno, se vuelve a validar lo afectado y se comprueba de nuevo la CI.
3. Una persona revisora autorizada para producción registra una aprobación formal `APPROVE`; no quedan solicitudes de cambios ni hilos bloqueantes sin resolver y se satisfacen las reglas de protección de rama aplicables.
4. La persona responsable toma entonces la decisión manual de fusionar. Este criterio no autoriza fusión automática ni despliegue automático; la publicación requiere su propio paso de release autorizado.

Hasta cumplir los cuatro puntos, el PR permanece abierto y en borrador. `mergeable: true` y una CI verde, por sí solos, no cambian el NO-GO.

## Alcance y protección de datos

El circuito de solicitudes de rectificación/sustitución/anulación/retirada cubre documentos obligatorios de `foreman_mandatory_documents). La rectificación versionada de jornadas históricas y documentos adicionales de `foreman_documents` no se unifica en este cambio. El almacenamiento local no es una copia de seguridad del servidor y el navegador puede retirar datos bajo presión de almacenamiento. No registrar ni adjuntar tokens, firmas, PDF ni payloads privados.

La matriz actualiza el estado de validación; no modifica el código funcional ni la base de datos de producción.