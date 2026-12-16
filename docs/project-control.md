# Proyecto · v1.24.0 (primera integración)

- Segundo elemento de menú en modo completo y guiado. Una obra, dos vistas. Carga bajo demanda; sin polling añadido. Guarda revisiones explícitas en `project_control`, aisladas por propietario y nombre de obra existente; historial inmutable por trigger. Archivo original privado por propietario, 50 MB por archivo. El módulo necesita conexión para guardar.
- Importe y jornales aprobados separados de las líneas vigentes, categoría/cualificación, tarifa día/mes, equivalencia de 30 jornales/mes configurable. Planifica plazas completas con calendario editable (o anual SAE), fechas y capacidad; conserva plazas futuras fijadas y contratos reales confirmados encajados. Si no puede respetar plazo, capacidad o proporción de contratos, avisa; no modifica importes para hacerlos cuadrar. Revisión art. 11.3 RD 939/1997 (80%; 70% solo con referencia de aprobación provincial). Art. 13 orientativo: 15 días/1 mes. Costes contractuales estimados, no nóminas. El listado de personas no prueba formalización; confirmar/excluir una vez en la ficha. Las modificaciones del registro actualizan la estimación.
- Importadores: ficha resumen PDF/imagen por texto/OCR del cliente; PDF de presupuesto/descompuesto con filas explícitas; Excel (encabezados reconocidos) y BC3 con capítulos, partidas y descomposición recursiva. Formatos heterogéneos, imágenes mixtas y geometría CAD requieren más validación. Los recursos de naturaleza desconocida no se contabilizan como materiales hasta clasificarlos. Los originales se conservan; no se deducen cantidades de un plano sin referencia y escala verificadas. Se pueden introducir mediciones de plano y contrastarlas con partidas. Auditoría aritmética, códigos repetidos, diferencias y falta de recursos; no certificación facultativa.
- Excel y PDF usan cabeceras institucionales; separación de partidas y descompuestos, materiales agregados por código/nombre/unidad, rendimientos, merma adicional y referencias. El coste real justificado debe aportarse de forma manual.

## Validación antes de difusión

1. `node --import tsx scripts/testProjectControl.ts` (incluye 717 jornales / 75.188,08 € de Algar).
2. `node scripts/testProjectControlSql.mjs` (PGlite, aislamiento, archivo y revisión).
3. `npm run lint`, `npm run build`, pruebas browser Chromium/WebKit y CI previa.
4. Aplicar `20261216110000_project_control.sql` en una instancia aislada antes de autorizar producción. Verificar RLS real y objetos privados con dos supuestos supervisores y sin sesión. Confirmar que no hay modificaciones de tablas de contrataciones existentes.
5. Importar originales reales completos (un proyecto BC3, otro PDF vectorial y escaneado, Excel y planos); cotejar con documentación facultativa y criterios Diputación/SEPE; probar descarga PDF/Excel en móvil/PC. No fusionar hasta comprobar.

## Pendiente de alcance ampliado

Medición automática fiable de geometría de planos PDF/DWG/DXF y su correspondencia semántica con partidas; validación automática de formalización desde documentos de contrato/prórroga; agrupación de materiales por familias y formatos comerciales; panel multióbra, certificaciones y cierre económico contrastado con nóminas y seguros sociales. No presentar estas funciones como terminadas. No modificar el presupuesto original, simular contratos o imputar costes no acreditados.
