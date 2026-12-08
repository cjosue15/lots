# Plan — App de registro de lotes · Invernadero Oro Verde

> Versión 1 (etapa inicial, alcance simple). Zona horaria: America/Lima.

## 1. Contexto

Invernadero Oro Verde produce hortalizas, principalmente pepino (japonés, holandés, etc.), además de tomate cherry y otras.

| Invernadero | Lotes |
|---|---|
| El Dorado | 3 |
| Bungalows | 12 |
| Carmen Alto | 9 |
| **Total** | **24** |

## 2. Objetivo

Que los ingenieros registren desde el celular **lo que se hizo hoy en cada lote**, para tener el historial completo de cada lote: cuándo empezó cada ciclo, en qué fase está, qué se hizo, quién lo hizo y cuándo terminó. El administrador consulta todo desde la web.

### Principios

- **Registrar lo del día.** Cada registro dice "hoy se hizo X". Si un lote no tiene registros nuevos, sigue en el último proceso registrado.
- **La plantilla es una guía, no un flujo obligatorio.** Las acciones se registran en cualquier orden, se repiten, se omiten o se agregan nuevas ("Otra acción"). La app no bloquea nada.
- **La fase no se elige a mano**: se calcula a partir de los registros.
- **Nada se borra.** Los errores se corrigen editando el registro, y queda guardado quién lo cambió y cuándo.
- **Fuera de alcance:** el control de producción (cosecha, bolsas o kg) lo maneja otra app.

## 3. Alcance

| Esta etapa | Etapas futuras |
|---|---|
| 3 invernaderos y 24 lotes (identificados por número) | Avisos ("falta registrar X") |
| Ciclos por lote, con historial | Recordatorios de las acciones generales |
| Registro de las acciones del día | Productos e inventario (§14) |
| Fase actual calculada automáticamente | Ficha de evaluación de plagas |
| Campos extra en texto libre | Reportes y gráficos |
| Edición solo de los registros propios, con auditoría | Fertilización con cilindros por invernadero (§15) |
| Una plantilla única, editable por el administrador | Cultivos y variedades por ciclo (incluidos lotes con más de una variedad a la vez) |

## 4. Usuarios y permisos

- **4 ingenieros** y **1 administrador**.
- **Cada ingeniero ve solo sus invernaderos:** por ejemplo, Alonzo Bungalows, Héctor Carmen Alto y Wilmer El Dorado. Saúl, jefe de ingenieros, tiene los tres. Dentro de sus invernaderos rotan, así que ven y registran en todos los lotes de ellos. El administrador ve todos.
  - **Dónde se asigna:** Administración → **«Accesos»** (solo admin). Se marca qué invernaderos ve cada correo, y se puede agregar un correo antes de que la persona entre por primera vez. Se guarda en nuestra base (`GreenhouseAccess`: correo + invernadero), no en Supabase, y se lee en cada petición, así que un cambio se aplica al instante.
  - **Sin invernaderos asignados no ve nada:** una cuenta nueva no queda abierta por olvido.
  - **Qué limita:** la vista general solo trae lotes de sus invernaderos. Abrir un lote, ciclo o registro de otro invernadero, o registrar, editar, anular o restaurar en él, responde 403. En el inventario el catálogo es compartido, pero el stock, el historial (kárdex), los ingresos, los ajustes y los mínimos se limitan a sus invernaderos.
  - **Transferencias:** se envían desde un invernadero suyo hacia cualquier otro, aunque no lo vea. Solo se anulan desde el lado del origen.
- Cada ingeniero **edita y anula solo los registros que él creó**. El administrador puede editar y anular todos (§9, "Anular un registro").
- El responsable de un registro es siempre el ingeniero que inició sesión.
- **Autenticación:** se usa el proyecto de Supabase `invernadero-auth`, que ya comparten las demás apps. El detalle está en §11.1.
- **Roles:** vienen de `public.application_memberships` con `application_id = 'lotes'`. `employee` equivale a ingeniero y `admin` a administrador. Un usuario sin membresía en `lotes` recibe 403.
- **Independencia:** esta app es independiente de `distribution`, que ya maneja lotes y campañas para la producción. No comparten base de datos ni códigos de lote. Más adelante se podría vincular.

## 5. Ciclos

- Un **ciclo** = lote + número correlativo dentro del lote + fecha de inicio + fecha de fin + estado (activo o cerrado). Por ejemplo: "Bungalows · Lote 5 · Ciclo 3".
- Cada lote tiene **un solo ciclo activo** a la vez y guarda todos los anteriores.
- Para empezar un cultivo nuevo, el ingeniero pulsa **"Nuevo ciclo"** y elige la fecha de inicio (hoy por defecto, §13). El ciclo activo anterior se cierra automáticamente con esa fecha.
- **Cultivos y variedades: quedan para la etapa 2.** Por ahora el ciclo no guarda qué se sembró. Un lote puede tener al mismo tiempo una parte de una variedad y otra parte de otra, y eso requiere un diseño propio (por ejemplo, varias variedades por ciclo con la proporción o las líneas de cada una).
- **Arranque desde cero:** cada lote empieza en el ciclo 1, con su primer registro con fecha de hoy. No se carga historial previo ni se importa nada de `distribution`.

## 6. Plantilla de acciones (única para todos los cultivos)

"Retiro del cultivo anterior" es la **primera** fase: cada ciclo empieza retirando las plantas del cultivo anterior, con el nematicida por riego, y termina con "Fin de cosecha".

| # | Fase | Acciones |
|---|---|---|
| 1 | Retiro del cultivo anterior | Aplicar nematicida por riego (una sola inyección) · Arrancar la planta de raíz · Cortar la raíz y botarla · Dejar secar la planta (3 a 5 días) · Retirar los pepinillos amarillos (fruto) y bajar la planta fuera del lote |
| 2 | Limpieza del campo | Recoger el plástico mush · Recoger las cintas de riego por goteo |
| 3 | Preparación del suelo | Poner guano en líneas y camellones · Remover la tierra y mezclar el guano (pala, trinche, pico) · Hacer huecos en la línea e incorporar la broza · Tapar los huecos con 15 cm de tierra |
| 4 | Instalación | Instalar la cinta de riego con goteros · Colocar el plástico mush · Aplicar nematicida por riego |
| 5 | Descomposición | Regar interdiario para descomponer el guano y la broza (10 a 15 días) |
| 6 | Plantines | Recibir los plantines · Trasplantar (en la primera hoja). El fungicida y enraizante (3 a 4 días después del trasplante) se registra con la acción general |
| 7 | Crecimiento | Crecimiento · Iniciar el tutorado (con la 5.ª hoja, unos 20 días después). Limpiar la planta (diario o interdiario) se registra con la acción general |
| 8 | Producción | Aplicar fertilizante de producción (3 veces por semana) · Evaluar fertilizantes (a los 35 días) · Iniciar la cosecha · En cosecha |
| 9 | Fin de cosecha | Terminar la cosecha |

### Acciones generales (sin fase)

Se registran el día en que se hacen. **No cambian la fase** y en esta etapa no generan recordatorios.

- Revisión de plagas y enfermedades
- Riego: con la casilla **Con productos** se anotan los productos que se mezclaron en el agua (las enmiendas). Cada uno se elige primero por tipo (una categoría: Fungicida, Foliares…, que solo filtra la lista), luego el producto, la cantidad y la unidad. Se descuentan del stock del invernadero y cuentan en Costos como una aplicación, siempre «por sistema»
- Fumigación: el tipo de aplicación (Mochila o Motor, uno para todo el registro y obligatorio) y los productos fumigados, cada uno elegido por tipo (una categoría que solo filtra la lista), producto, cantidad y unidad. Descuentan stock y cuentan en Costos como una aplicación, siempre «fumigación»
- Registro de humedad (interdiario): antes «Riego y registro de humedad», hasta que el riego tuvo su propia acción

Riego y Fumigación reemplazan a Aplicar químico, Fungicida y enraizante y Foliares, que ya no están en el seed. Donde ya existían se desactivan en Plantilla; sus registros quedan en el historial.
- Control de calidad
- Limpiar la planta (diario o interdiario, desde Crecimiento): se le sacan las hojas viejas de abajo, que no la dejan crecer bien. En la vista 3D, en un lote en Producción las plantas se ven altas y con fruto; en las otras fases, como en Crecimiento

## 7. Cálculo de la fase actual

**Regla: la fase más avanzada que tenga al menos un registro en el ciclo activo.**

```
fase_actual(ciclo):
  si ciclo.estado = cerrado     → "Ciclo cerrado"
  registros = registros del ciclo con fase_id no vacía y sin anular
              (excluye acciones generales, "Otra acción" sin fase y anulados)
  si no hay registros           → "Sin registros"
  devolver la fase con mayor `orden` entre esos registros
```

- Se calcula al consultar y no se guarda. Con 24 lotes es instantáneo y nunca se desincroniza.
- Un registro tardío de una fase anterior no hace retroceder la fase.
- **La fase solo retrocede al anular un registro** (§9): si se anula el único registro de la fase más alta, el lote vuelve a la fase más alta que le quede. Así se corrige una acción registrada por error en una fase posterior.
- **Días del ciclo** = hoy − `ciclo.fecha_inicio`.

## 8. Formulario "Registrar acción"

Se abre desde la vista del lote, con el lote y su ciclo activo ya seleccionados.

1. **Acción:** lista agrupada por fase, más las acciones generales y **"Otra acción"** (texto libre y fase opcional).
2. **Fecha:** hoy por defecto, editable.
3. **Avance:** botones 25 % · 50 % · 75 % · **Terminada** (la marcada por defecto). Sirve para las acciones que no se terminan en el día, por falta de personal o por otras prioridades.
   - Es **acumulado**: cuánto va en total, no lo de ese día. Día 1 "Colocar el plástico Mush" al 25 %, día 2 la misma acción al 75 %, día 3 Terminada.
   - **Registrar la misma acción otra vez la continúa** (en el mismo ciclo; en "Otra acción", la del mismo nombre y fase). Lo que vale es su último registro sin anular: si ese quedó a medias, la acción está **pendiente**; si quedó Terminada, ya no. Por eso no hay nada que cerrar a mano: una acción general a medias (por ejemplo, limpiar la planta al 50 %) deja de estar pendiente cuando se vuelve a registrar.
   - Si la acción elegida quedó a medias, el formulario lo dice: "Continúa: 25 % el 5 dic".
   - No cambia la fase (§7): una acción a medias cuenta igual que una terminada. Se puede editar como cualquier campo, y anular el último registro devuelve la acción al avance del anterior.
4. **Campos extra según la acción.** Son **todos opcionales**: la API solo valida su tipo de dato (texto, sí/no o una de las opciones), nunca exige que se llenen. La única excepción es el **tipo de aplicación** de Fumigación, que es obligatorio y va debajo de la fecha, fuera de los detalles.

   | Tipo de detalle | Campos |
   |---|---|
   | `aplicacion` (nematicida, fungicida, enraizante, foliares, fertilizantes, químico) | Producto (texto) · Dosis (número) con unidad: Mililitros o Miligramos · Forma de aplicación: Por sistema o Fumigación |
   | `riego` | Humedad (texto libre) |
   | `riego_enmiendas` (`IRRIGATION_MIX`) | Con productos (sí/no) · si sí, productos como en `aplicacion`, con un filtro de tipo por categoría y siempre por sistema |
   | `fumigacion` (`SPRAY`) | Tipo de aplicación (**obligatorio**), uno para todo el registro: Mochila o Motor · productos como en `aplicacion`, con un filtro de tipo por categoría y siempre por fumigación |
   | `plagas` | Resultado (texto) · ¿Se aplicó químico? (sí/no) |
   | `eval_fertilizante` | Resultado: funcionó bien / hay que cambiarlo |
   | `ninguno` | — |

5. **Notas:** texto libre.
6. **Responsable:** el usuario que inició sesión (automático).

## 9. Modelo de datos

Los nombres de modelos y campos van **en inglés**, según la convención de §11.2. Entre paréntesis está el concepto en español.

```
Greenhouse ──< Lot ──< Cycle ──< ActionLog ──< ActionLogChange
                                     │
                                     ├── Action ──> Phase (opcional)
                                     └── User
```

| Modelo (concepto) | Campos |
|---|---|
| `Greenhouse` (invernadero) | id, name |
| `Lot` (lote) | id, greenhouseId, number, active |
| `Phase` (fase) | id, order, name |
| `Action` (acción de la plantilla) | id, phaseId (vacío = acción general), name, code (clave única y opcional para la vista 3D), order, detailType, active |
| `Cycle` (ciclo) | id, lotId, number (correlativo por lote), startDate, endDate, status (ACTIVE/CLOSED), createdById, createdAt |
| `ActionLog` (registro) | id, cycleId, actionId (vacío = "Otra acción"), name (copia), phaseId (copia), date, details (JSONB), notes, progress (1 a 99; vacío = terminada, §8), userId, createdAt, updatedAt, voidedAt, voidedById, voidReason |
| `ActionLogChange` (cambio de registro) | id, actionLogId, userId, changedAt, before (JSONB), after (JSONB) |
| `User` (usuario local) | id, authId (`auth.users.id`, único), displayName, email, createdAt |

### Reglas

- Todas las llaves primarias son `String @id @default(uuid())`.
- Índice único parcial: un solo `Cycle` con estado `ACTIVE` por `lotId`.
- Unicidad de `(greenhouseId, number)` en `Lot` y de `(lotId, number)` en `Cycle`.
- El `name` y el `phaseId` se **copian** al crear el registro, para que editar la plantilla no altere el historial.
- Las acciones se **desactivan**; nunca se borran.
- Cada edición de un registro crea un `ActionLogChange` con los valores anteriores y nuevos, dentro de la misma transacción.
- `details` se valida en la API según el `detailType` de la acción.

### Anular un registro

Un registro **no se borra**: se anula, para que quede constancia de que se hizo y se corrigió.

- **Quién:** el ingeniero anula sus propios registros y el administrador cualquiera (§4). No hay límite de tiempo.
- **Motivo obligatorio,** por ejemplo "Se registró en el lote equivocado". Se guardan `voidedAt`, `voidedById` y `voidReason`.
- **Se puede restaurar.** Si se anuló por error, el botón **«Restaurar registro»** del detalle lo devuelve a su estado. Pueden hacerlo las mismas personas que pueden anularlo (el autor y el administrador). Vuelve a contar para la fase, el stock y los costos: sus productos del catálogo se descuentan otra vez, con la fecha del registro, aunque el producto esté desactivado. La anulación que deshizo (quién, cuándo y el motivo) queda en el historial de cambios como «Estado: Anulado por … → Restaurado», así que el registro aparece como editado. No se bloquea aunque el stock quede negativo (como cualquier aplicación, §14), pero el diálogo de restaurar avisa qué productos quedarían por debajo de cero en el invernadero del lote, por ejemplo «Manvert: 0 L → −0.25 L».
- **Fase:** se recalcula sin contar los anulados (§7), así que puede retroceder.
- **Stock:** si el registro tenía productos, se borran sus movimientos de consumo en la misma transacción y el stock vuelve a subir. Los productos del registro se conservan para el historial.
- **Lo que deja de contar:** la fase, el "Último registro", las acciones generales de hoy, la animación de la vista 3D, el consumo y el costo por lote.
- **Cómo se ve:** en la línea de tiempo y en el detalle aparece **tachado y en gris**, con la etiqueta "Anulado", quién lo anuló, cuándo y el motivo. Un registro anulado ya no se puede editar.
- **`User` no guarda el rol.** El rol se obtiene siempre de `application_memberships` (§11.1). La fila local se crea automáticamente la primera vez que el usuario entra y sirve para la autoría y para mostrar su nombre.

## 10. Pantallas

| Pantalla | Dispositivo | Contenido |
|---|---|---|
| Vista general | Celular y web | Lotes agrupados por invernadero, con número de ciclo, fase actual, acciones generales de hoy, días del ciclo y último registro |
| Vista del lote | Celular y web | Ciclo activo, fase actual, acciones generales de hoy, línea de tiempo de registros, botones "Registrar acción" y "Nuevo ciclo" |
| Registrar / editar acción | Celular | Formulario de §8 |
| Historial de ciclos | Celular y web | Ciclos del lote: número, inicio, fin y duración |
| Detalle del registro | Celular y web | Datos, historial de cambios y botón "Anular registro" con motivo (§9) |
| Administración | Web (solo admin) | Fases y acciones de la plantilla, lotes |
| Productos e inventario | Web (admin e ingenieros; precios y costos solo admin) | Catálogo, stock, historial, ingresos, ajustes y costos (§14) |

- **Acciones generales de hoy:** las acciones sin fase (generales y "Otra acción" sin fase) no cambian la fase (§7). Si hay alguna registrada hoy, la vista general, la vista del lote y el recuadro de la vista 3D la muestran bajo la fase ("Hoy: Riego"). Las tres muestran las 3 más recientes, en lista, y "+N más" si hay más. Al día siguiente deja de mostrarse. El "Último" de la vista general y del recuadro 3D es la última acción con fase, así que no repite la acción general.
- **Avance (§8):** una acción a medias lleva su porcentaje en "Hoy" y en "Último" ("Último: Colocar el plástico Mush, ayer · 25 %"). Las demás acciones pendientes del ciclo se listan como **"Pendiente:"** con su avance y el día de su último registro: 3 y "+N más" en la vista general y el recuadro 3D, todas en la vista del lote (que no tiene "Último", así que ahí también entra la última acción con fase si quedó a medias). En la línea de tiempo queda **un registro por día** (cada uno con su autor, notas y productos): el que quedó a medias muestra una barra con su porcentaje, y si el registro anterior de la misma acción había quedado a medias, dice de dónde viene ("75 % · venía de 25 %", "Terminada · venía de 75 %"). Un registro anulado nunca cuenta como el anterior. El detalle del registro muestra lo mismo en "Avance", y el historial de cambios registra sus ediciones ("Avance: 25 % → Terminada").

### Administración (etapa 1)

- **Fases:** solo se renombran. Siguen siendo 8, con orden fijo; no se agregan, quitan ni reordenan. Más adelante se podría permitir, pero la barra de fases (8 segmentos) y la regla de §7 tendrían que adaptarse a un número variable.
- **Acciones:** se crean, se renombran, se cambian de fase o de tipo de detalle, se ordenan dentro de su grupo y se desactivan o reactivan. Los registros ya hechos no cambian (§9: el nombre y la fase se copian).
- **Lotes:** se agregan a un invernadero y se desactivan o reactivan. Un lote desactivado no aparece en la vista general, pero conserva sus ciclos.

### Vista 3D de los lotes (administración)

Página `/admin/map` (pestaña "Vista 3D"), solo para el admin, hecha con three.js. El código está en `web/src/app/modules/admin/features/farm-map/`.

- **Carga bajo demanda:** al entrar no se carga nada en 3D. Primero se elige un invernadero, en tarjetas con su número de lotes, cuántos tienen registros hoy y cuántos llevan 3 días o más sin registros. Recién entonces se descarga three.js y se construye solo ese invernadero. "Todos" (o "Ver todos juntos") construye los tres, pero solo si se elige.
- **Distribución (`layout.ts`):**
  - Sin techos, arcos, paredes ni malla, porque tapaban los lotes. Cada invernadero es solo su piso claro con los lotes encima.
  - **El Dorado** sigue el croquis de la granja: tres lotes separados en una columna, con el 3 al fondo y el 1 adelante, cada uno con su propio piso. Entre el 2 y el 3 está la choza del guardián. Entre el 1 y el 2 están la piscina, pegada al 2, y un cuadrado de plantas, pegado al 1.
  - **Carmen Alto** sigue su croquis, con lotes del tamaño de los de El Dorado. Un invernadero grande con los lotes 1 a 6 en dos columnas: el 1 y el 2 al fondo, el 5 y el 6 adelante. A su derecha, pegado al invernadero, un cobertizo de techo verde junto a la mitad del fondo del 2; más afuera, una franja sin lote con arbolitos al lado del 2 y el 4, y adelante el lote 7, a cielo abierto, al lado del 6. Detrás del invernadero, a cielo abierto, el 8 y luego el 9, sobre la columna del 2, con el reservorio de agua al lado del 8. Los lotes a cielo abierto no llevan piso.
  - **Bungalows** sigue su croquis, con lotes del tamaño de los de El Dorado y cada uno con su propio piso. Al fondo, del 12 al 8 de izquierda a derecha; en medio, del 7 al 4; y adelante del 4, en columna, el 3, el 2 y el 1. Entre las dos filas, el almacén debajo del 9, a su derecha los dos camiones (`scene/truck.ts`: un Hyundai H100 blanco con barandas bajas y un Dongfeng DF-815 azul con barandas altas de madera y ruedas traseras dobles) y la oficina más a la derecha.
  - **Otros invernaderos sin croquis:** esquemáticos, con lotes del mismo tamaño ordenados por número, hasta 6 por fila.
  - **No se copian las medidas reales:** los lotes de El Dorado son del mismo orden de tamaño que los demás, para que en "Todos" se vean a una escala parecida.
  - **Otro invernadero con distribución real:** se agrega en `SHAPES` (`layout.ts`) por nombre de invernadero, a partir de su croquis.
- **Cada lote muestra su fase**, con geometría simple generada por código (sin modelos externos):

  | Fase | Cómo se ve |
  |---|---|
  | Sin ciclo o sin registros de fase | Tierra lisa |
  | 1. Retiro del cultivo anterior | Plantas secas y caídas |
  | 2. Limpieza del campo | Tierra con restos de plástico y cintas |
  | 3. Preparación del suelo | Camellones con montículos de guano |
  | 4. Instalación | Camellones cubiertos con mush y cinta de riego |
  | 5. Descomposición | Mush con tierra húmeda y oscura alrededor |
  | 6. Plantines | Plantas pequeñas en línea |
  | 7. Crecimiento | Plantas altas con hilos de tutorado |
  | 8. Producción | Plantas altas con pepinos |
  | 9. Fin de cosecha | Plantas altas, sin pepinos |

  En el código (`bedStage` en `worker-actions.ts`), la vista numera los aspectos del lote en orden de crecimiento, con las plantas secas al final, porque cada aspecto parte del anterior (cinta, plástico, plantas). Por eso la fase 1 se dibuja como el aspecto 8, las demás un número menos, y Fin de cosecha como Producción.

- **Actividad reciente:**
  - Un lote con registros hoy lleva un marco dorado y su número en dorado.
  - Un lote con 3 días o más sin registros no se tapa (la capa blanca confundía). Solo cambia su etiqueta: gris con borde punteado, un reloj y los días ("7 d").
  - La tarjeta y la lista dicen los días exactos ("7 días sin registros").
- **Trabajador animado** en cada lote con un ciclo activo, haciendo la acción de su último registro con fase. Sigue así hasta que se registre otra acción, aunque el registro sea de días atrás. Una acción general (riego, revisión de plagas...) se muestra solo el día en que se registra; al día siguiente vuelve la última acción con fase. Si el registro de hoy no tiene animación ("Otra acción"), también se muestra la última acción con fase. El marco y la etiqueta del lote siguen indicando si hubo registros hoy:
  - **Relación acción → animación:** cada acción tiene un código estable, la columna `Action.code`. Es texto único y opcional, y no cambia aunque la acción se renombre. El id no sirve porque es distinto en cada base de datos. El nombre tampoco, porque se renombra y hay nombres repetidos ("Aplicar nematicida por riego" está en las fases 1 y 4). El seed asigna los códigos de las acciones actuales (`recoger-mush`, `hacer-huecos`, `nematicida-cierre`, …), y `GET /lots` devuelve el código del último registro.
  - **Catálogo (`worker-actions.ts`):** cada código apunta a un movimiento base más una variante (los objetos que lleva, el estilo y el color del producto), así que cada acción se ve distinta. Hay 11 movimientos base:
    - recoger
    - lampa: dar vuelta la tierra, cavar con la broza al lado, o empujar tierra
    - echar guano
    - tender: deja la cinta o el plástico en el lote
    - fumigar: mochila del color del producto, con lanza, manguera y rocío que sale de la boquilla
    - regar por la cinta: abre la válvula y gotean todos los goteros; con bidón rojo en el nematicida por riego. En "Riego" (general) se abre la válvula y gotea la cinta; en "Registro de humedad" (general) el trabajador solo anota en una libreta, sin goteo. En Limpieza del campo y Preparación del suelo (o sin registros) todavía no hay cinta, así que no se dibujan gotas y solo se ve al trabajador anotando
    - trasplantar
    - cargar
    - tutorar o limpiar
    - cosechar
    - revisar
  - **Trabajador (`scene/worker.ts`):** low-poly, hecho con formas simples, con sombrero y camisas de colores variados. Camina por el surco entre las dos primeras líneas. En Crecimiento, Producción, Fin de cosecha y Retiro del cultivo anterior trabaja desde el pasillo junto al lote, porque las plantas altas lo taparían.
  - **El lote cambia con el trabajo (`ridge` en el catálogo):** en algunas acciones, mientras está el trabajador, el lote no se dibuja según su fase sino según la tarea. Las otras filas se ven con la tarea ya hecha, y la primera cambia a medida que el trabajador avanza. Al llegar al final, la animación empieza de nuevo. Hoy aplica a:
    - `recoger-mush` (`pull-plastic`): camellones con plástico y cinta; el plástico desaparece delante del trabajador.
    - `recoger-cintas` (`pull-tape`): tierra con cinta; la cinta desaparece delante del trabajador.
    - `poner-guano` (`drop-guano`): montones de guano en el centro de la línea, que aparecen detrás del trabajador.
    - `remover-tierra` (`mix-guano`): el guano se mezcla con la pala y deja el camellón más oscuro.
    - `hacer-huecos` (`fill-broza`): zanja al centro de cada línea, que se llena de broza.
    - `tapar-huecos` (`cover-broza`): la broza se tapa con una capa de tierra (los 15 cm del campo).
    - `instalar-cinta` (`lay-tape`): tierra con cinta; el trabajador camina de espaldas desenrollando la cinta de la primera fila.
    - `nematicida-instalacion` y `nematicida-cierre` (`drip`, sin `ridge`): el trabajador está agachado al final de las líneas abriendo la válvula de la matriz, y de cada gotero de la cinta caen gotas. En instalación el lote se dibuja como en Instalación; en el retiro del cultivo anterior, con su fase.
    - `regar-interdiario` (`drip`): igual, solo con agua y sin bidón; el lote se dibuja como en Descomposición.
    - `recibir-plantines` (`carry`): el trabajador lleva una caja blanca con plantines; el lote se dibuja como en Descomposición, sin nada plantado.
    - `trasplantar` (`plant-seedlings`): las otras filas ya tienen sus plantines; el trabajador, arrodillado con la caja en el suelo, planta la primera uno por uno. El plantín es un cubo de sustrato con dos tallos y hojas anchas (`scene/seedling.ts`).
    - `fungicida-general` en un lote en Plantines (fase 6) (`drench-seedlings`): el fungicida y enraizante de 3 a 4 días después del trasplante se registra con la acción general, y la vista lo dibuja así: las otras filas ya tienen una mancha húmeda de producto en la base de cada plantín. En la primera el trabajador, con la mochila y desde el borde del lote, se detiene en cada plantín, apunta la lanza a su base y la rocía hasta que se moja el plástico alrededor.
    - `crecimiento` (`inspect`): los plantines creciendo, todavía sin tutorar: el doble de su tamaño y sin pitas, y el trabajador recorre el lote con su tablilla.
    - `iniciar-tutorado` (`tie-plants`): pitas ya colgadas del alambre; las otras filas tienen sus plantas jóvenes paradas en su pita. En la primera las plantas están echadas sobre el plástico y el trabajador, de cara a la fila, se agacha en cada una, la levanta y la amarra arriba. El lote se dibuja como en Crecimiento.
    - `limpiar-planta` (`prune-leaves`, acción general): plantas en crecimiento; en las otras filas ya están limpias, con el tallo pelado abajo y sus hojas viejas (amarillentas) tiradas sobre el plástico. En la primera el trabajador, agachado de cara a la fila, corta con tijera las 3 hojas viejas de cada planta, que caen al plástico, y pasa a la siguiente.
    - `fertilizante-produccion` (`drip`): igual que el nematicida, con gotas blancas, entre las plantas que empiezan a producir (Producción, con flores y todavía sin pepinos).
    - `evaluar-fertilizantes` (`note`): el trabajador recorre el pasillo planta por planta; en cada una se voltea, la mira de abajo arriba levantando una hoja y anota con lápiz en su tablilla.
    - `cosecha` (`harvest-fruit`): plantas en producción; en las otras filas ya se cosechó y solo quedan pepinos chicos. En la primera el trabajador, de cara a la fila, alcanza cada pepino maduro, lo arranca y lo pone en la canasta, que se va llenando.
    - `fin-cosecha` (`inspect`): plantas en producción sin pepinos; el trabajador recorre el pasillo con su tablilla revisándolas.
    - `arrancar-planta` (`uproot`): las plantas muertas siguen colgadas de su pita; en las otras filas ya están arrancadas, con la raíz y el terrón al aire. En la primera el trabajador, parado en el borde del lote de cara a la fila, se agacha a cada planta y la jala de la base; la planta sube y queda colgada con la raíz afuera.
    - `cortar-raiz` (`cut-root`): todas las plantas ya arrancadas y colgadas; en las otras filas sin raíz, y las raíces tiradas en el piso fuera del lote. En la primera el trabajador, agachado con el machete, corta la raíz de cada planta, la levanta y la tira por encima del hombro fuera del lote.
    - `secar-planta` (`dry-plants`): todas las plantas arrancadas, sin raíz, colgadas de su pita; las raíces en el piso fuera del lote. Con el tiempo las plantas pasan de amarillo a marrón seco y van soltando hojas que caen al plástico (el ciclo se repite). El trabajador, desde el borde del lote, va planta por planta frotando una hoja para ver si ya secó.
    - `bajar-planta` (`clear-plants`): en las otras filas solo quedan las pitas; sus plantas secas y los pepinillos amarillos están tirados en el piso fuera del lote. En la primera el trabajador, desde el borde, arranca cada pepinillo amarillo y lo tira fuera del lote; con la planta ya limpia la baja de su pita y la tira también afuera.
  - Las plantas de pepino (`scene/plant.ts`) son una guía delgada que sube por la pita, con hojas anchas lobuladas en sus peciolos alrededor del tallo y flores amarillas; en producción son más altas, con más flores y pepinos. En el retiro del cultivo anterior (fase 1) son la misma planta muerta: guía café, hojas secas amarillas y cafés colgando arrugadas, unas todavía paradas e inclinadas y otras caídas sobre el camellón.
    - `colocar-mush` (`lay-plastic`): camellones con cinta y plástico; la primera fila sin nada, donde el trabajador desenrolla el plástico caminando de espaldas.
  - **Acción nueva o editada:** el admin la crea o renombra en la plantilla. Luego, con Claude Code, se le asigna un código en la base y se agrega su entrada en el catálogo. Sin código (o con un código que no está en el catálogo) la acción no tiene trabajador.
- **Interacción** (controles tipo mapa):
  - Arrastrar (o un dedo) desplaza la vista.
  - La rueda o pellizcar acerca hacia el cursor.
  - El botón derecho (o dos dedos) gira la vista.
  - El desplazamiento se detiene en el borde de los lotes.
  - Hay botones para cambiar de invernadero.
  - Un invernadero claramente alargado (como El Dorado) se mira de costado para que ocupe la pantalla.
  - Al pasar o tocar un lote aparece una tarjeta con su fase, el día del ciclo y el último registro. Al hacer clic, la tarjeta queda fija con "Abrir lote".
- **Datos:** `GET /lots` (fase, días y último registro con su código), sin endpoints nuevos.
- **Rendimiento:**
  - three.js se carga solo al elegir un invernadero.
  - Se dibuja solo cuando algo cambia, salvo mientras hay trabajadores: entonces se anima en cada cuadro, con pausa automática al cambiar de pestaña.
  - Se liberan los recursos al salir de la página.
- **Accesibilidad:** la misma información como lista ("Ver como lista"), también cuando el navegador no soporta WebGL. Con "reducir movimiento" la cámara salta en vez de deslizarse y los trabajadores quedan quietos en su pose.
- **Después (v2):**
  - Línea de tiempo para reproducir el avance día a día (necesita un endpoint con la fase por día).
  - Que el código de la acción también cambie el dibujo del lote, por ejemplo que se vean las cintas después de "Instalar la cinta de riego" aunque la fase sea la misma.

## 11. Tecnología e infraestructura

Se replica el stack y las convenciones del proyecto `distribution` (`~/dev/distribution/stack-context.md`).

| Capa | Elección |
|---|---|
| Estructura | Monorepo con `/front` y `/back`, y `docker-compose.yml` para el PostgreSQL local |
| Frontend | Angular 22 como PWA, con spartan-ng (HLM), Tailwind CSS v4, `@ng-icons/lucide`, signals, ReactiveForms y toasts (sonner) |
| Backend | NestJS 11 (API REST), `class-validator` y `ValidationPipe` global. Sin Swagger |
| Base de datos | PostgreSQL propio. Supabase se usa **solo para la autenticación** |
| ORM y migraciones | Prisma 7 |
| Autenticación | Supabase `invernadero-auth` (§11.1) |
| Despliegue | Dokploy con 3 servicios: front (Caddy), back (Node 24) y PostgreSQL con respaldos diarios |
| Conectividad | Hay señal en los invernaderos, así que no se requiere modo sin conexión |

### 11.1 Autenticación (mismo patrón que `distribution`)

**Frontend**
- Inicia sesión con `@supabase/supabase-js` usando solo la **publishable key**. La sesión la maneja el SDK.
- Un interceptor funcional agrega `Authorization: Bearer <token>` **solo** a las peticiones a `environment.apiUrl`.
- Al arrancar, la app hace **una sola** llamada a `GET /me`, que devuelve el usuario y su rol. El resultado queda en un signal del `AuthService` y lo reutilizan los guards y las pantallas. **No se vuelve a pedir en cada página.**

**Backend**
- `SupabaseAuthGuard` global (`APP_GUARD`) valida el JWT con `verifyCredentials` contra el JWKS público (`SUPABASE_URL` y `SUPABASE_JWKS_URL`). `@Public()` excluye rutas.
- `ApplicationAccessService` consulta `application_memberships` (`select=role`, `application_id=eq.lotes`) por REST, con la publishable key y el JWT del usuario. Las reglas de seguridad (RLS) de Supabase solo le permiten leer su propia fila.
- El rol queda en `request.user` y se lee con `@CurrentUser()`. Un decorador `@Roles('admin')` protege las rutas de administración.
- **El backend no guarda ninguna clave secreta de Supabase.**

**Cómo se evitan las peticiones duplicadas a Supabase: una consulta por token**

Es el mismo criterio que usa el frontend de `distribution`, aplicado también en el backend. El rol se consulta **una sola vez por token**: la primera petición con un token nuevo (al iniciar sesión o después de que Supabase lo renueve, aproximadamente cada hora) hace la consulta, y las demás peticiones con ese token usan el resultado guardado. **No hay ningún temporizador.**

1. **Caché en memoria por token** en `ApplicationAccessService`: `Map<tokenKey, { userId, role, exp }>`. La clave `tokenKey` es el hash SHA-256 del JWT, para no guardar el token en texto plano. La entrada dura hasta el `exp` del propio JWT (ya verificado por el guard).
2. **Agrupación de peticiones simultáneas:** un `Map<tokenKey, Promise>` hace que, si al arrancar la app llegan varias peticiones a la vez con el mismo token nuevo, se haga **una sola** consulta y todas esperen su resultado.
3. **No se guarda en caché el "sin acceso" (403) ni los errores (503)**, para que la siguiente petición pueda reintentar.
4. **Limpieza:** las entradas con `exp` vencido se borran al leerlas, y además con un barrido ocasional al insertar una nueva.
5. **La validación del JWT no hace ninguna petición**, porque las claves públicas (JWKS) las guarda en caché la librería `jose`. La firma y la expiración se siguen validando **en cada petición**.
6. **En el frontend**, `GET /me` se llama una vez por token, con el mismo patrón que `auth.service.ts` de `distribution` (caché por token y usuario, y se borra en `onAuthStateChange`). No se consulta Supabase directamente desde Angular para los permisos.

Resultado: **una consulta a Supabase por usuario y por token**, es decir, aproximadamente una por hora por cada ingeniero activo.

> **Contrapartida:** si se quita o cambia el rol de un usuario, el cambio se aplica cuando se renueva su token, como máximo en 1 hora (el tiempo de vida del JWT en Supabase, configurable en Auth → JWT expiry). Si alguna vez hace falta revocar al instante, se puede agregar un endpoint de administrador que vacíe la caché de ese usuario.
>
> **Por qué no por sesión (`session_id`):** la sesión sobrevive a las renovaciones del token, así que un cambio de rol no se aplicaría hasta que el usuario cierre sesión. Con la caché por token, al menos se vuelve a verificar en cada renovación.
>
> **Por qué no guardar el rol en la base de datos local:** quedaría desactualizado sin un proceso que lo sincronice, y la fuente de verdad es `application_memberships`.

### 11.2 Convenciones

- **El código va en inglés** (identificadores, endpoints, rutas, DTOs, modelos de Prisma) y **todo lo que ve el usuario va en español**.
- **Solo `pnpm`** (nunca `npm` ni `npx`).
- **Hora de Perú** (UTC−5, sin horario de verano): los instantes se guardan en UTC y las fechas de día se calculan con helpers de hora de Perú (como `peru-date.ts`). Los registros usan `@db.Date`.
- **Las migraciones, el seed y las instalaciones de paquetes los ejecuta el usuario, manualmente.**
- El frontend sigue los mismos patrones que `distribution`: componentes standalone, `inject()`, `@if`/`@for`, guards e interceptores funcionales, rutas con carga diferida y módulos con `features/`, `components/`, `services/` y `models/`.

### 11.3 Instalable (PWA)

- Se instala en el celular como **"Invernadero Oro Verde"** (bajo el ícono: "Oro Verde"), con el logo sobre fondo blanco. Usa `@angular/service-worker`.
- El service worker guarda **solo los archivos de la app** (JS, CSS, fuentes e íconos) para que abra rápido. **Nunca guarda `/api`**, así nadie ve stock o registros viejos.
- **Aviso de versión nueva** (`AppUpdateService`): el service worker baja cada deploy en segundo plano y la app muestra "Hay una versión nueva" con **Actualizar**, que recarga la página. Nunca recarga sola, para no perder un formulario a medio llenar. Revisa al abrir, al volver a primer plano y cada hora (empezando cuando la app está estable, para no retrasar el registro del service worker). Si la versión guardada se rompe, avisa "La app necesita recargarse".
- No se usa `activateUpdate()`: cambiar de versión sin recargar puede romper las rutas que se cargan aparte.
- **Despliegue:** el front debe servirse por HTTPS, devolver `index.html` en todas las rutas y no guardar en caché `index.html`, `ngsw.json` ni `ngsw-worker.js`.
- El service worker solo funciona en el build de producción, no con `ng serve`.

## 12. Orden de construcción

1. **Base:** esquema de Prisma, migraciones y datos iniciales (invernaderos, lotes, fases y acciones con su tipo de detalle).
2. **API:** lotes, ciclos (incluido "Nuevo ciclo"), registros, cálculo de fase y validación de `detalles`.
3. **Autenticación:** guard, `ApplicationAccessService` con caché por token, `GET /me`, `@Roles`, y permisos (editar solo lo propio; el admin edita todo).
4. **Frontend para celular:** vista general, vista del lote y formulario de registro.
5. **Historial:** historial de ciclos, edición con `registro_cambio` y detalle del registro.
6. **Administración web y despliegue** en Dokploy.
7. ~~**Piloto** con los 4 ingenieros y ajustes.~~ (hecho)

## 13. Pendientes antes de construir

- ~~Integración de la autenticación~~: resuelta (§11.1).
- ~~Usuarios en `lotes`~~: resuelta. Ya están las cuentas y membresías del administrador y de los ingenieros en Supabase, y cada ingeniero tiene sus invernaderos en «Accesos» (§4).
- ~~Nombres de las variedades~~: las variedades pasan a la etapa 2.
- ~~Lista de cultivos~~: los cultivos pasan a la etapa 2.
- ~~Tipo de detalle de cada acción~~: confirmado (§8), con todos los campos opcionales.
- ~~Por confirmar: ¿cómo se aplica el fungicida y enraizante?~~ (fase 6): con mochila, dirigido a la base de cada plantín. La vista 3D ya lo muestra así.
- ~~Por decidir: ¿juntar "Recibir los plantines" y "Trasplantar"?~~ (fase 6, §6): se quedan como dos acciones separadas.
- ~~Fecha de inicio de un ciclo con fecha pasada~~: resuelta. "Iniciar ciclo" y "Nuevo ciclo" piden la **fecha de inicio**, con hoy por defecto, para poder registrar lo que se hizo desde que empezó el cultivo (por ejemplo, al salir a producción con lotes que ya llevan semanas). No puede ser posterior a hoy, ni anterior al inicio del ciclo activo ni a su último registro sin anular: el ciclo activo se cierra ese día, así que ninguno de sus registros puede quedar después. La API valida lo mismo.

## 14. Productos e inventario (etapa 2)

Hoy el producto de una aplicación es texto libre. La idea es tener un **catálogo de productos con su stock**: registrar lo que entra a cada invernadero, descontar lo que se usa en cada aplicación y avisar cuando algo se está acabando.

Las facturas de compra **no** se registran aquí: ya las lleva otra aplicación. Aquí solo se anota cuánto entra de cada producto.

### Qué se quiere lograr

- **Catálogo:** cada producto con su nombre comercial, sus **ingredientes activos** (uno o más, cada uno con su concentración), sus **categorías** (una o más: químico, fertilizante, foliar…), la marca y la medida en que se compra (LT, KG o GR).
- **Ingresos de stock:** cuando llega un producto, el administrador anota cuánto entró y a qué precio por unidad (obligatorio, lo copia de la factura). Cada ingreso **suma** al stock.
- **Consumo:** al registrar una aplicación (§8), el producto se elige del catálogo y lo usado **se descuenta** del stock.
- **Historial (kárdex):** por producto, todas sus entradas y salidas con fecha, lote y responsable, y el stock que queda después de cada una.
- **Alertas:** un producto con stock por debajo de su mínimo, o sin stock, se marca en la administración.
- **Stock por invernadero:** cada invernadero tiene su propio stock y su propio mínimo de cada producto.

### Decidido

- **Un inventario por invernadero.** Cada invernadero recibe sus propias compras y usa sus propios productos: un ingreso entra a un invernadero y una aplicación descuenta del invernadero de su lote. El catálogo (nombre, categoría y unidad) es uno solo para todos. No hay almacén general aparte de los 3 invernaderos.
- **Stock mínimo por invernadero:** cada producto tiene un mínimo distinto en cada invernadero, y la alerta es por producto e invernadero.
- **El precio es global:** el costo promedio de un producto se calcula con los ingresos de todos los invernaderos juntos.
- **Transferencias entre invernaderos:** con «Transferir» en el detalle del producto se pasa una cantidad de un invernadero a otro (por ejemplo, 5 L de Bungalows a Carmen Alto). Se guarda como dos movimientos `TRANSFER` con el mismo día y la misma transferencia: uno resta en el origen y otro suma en el destino. No se puede transferir más de lo que hay en el origen (ni ese día ni hoy), ni con fecha anterior al inventario inicial de alguno de los dos. No lleva precio: como el precio es global, no cambia los costos. Se puede **anular**: se borran sus dos movimientos y cada invernadero vuelve a su stock sin ella.
- **El administrador y los ingenieros** crean y editan productos y categorías, registran los ingresos de stock, hacen los ajustes de inventario y las transferencias entre invernaderos. Los ingenieros entran por "Inventario" en la barra superior (`/admin/products`), solo ven esa sección de la administración y escriben el precio de cada ingreso (lo copian de la factura que reciben con el producto), pero **no ven precios después**: la API les devuelve el costo promedio y el precio de cada movimiento vacíos, y la pestaña "Costos" sigue solo para el admin.
- **Categoría inicial:** Fertilizante. Las demás las crea el seed del inventario o el administrador.
- **Un producto tiene uno o más ingredientes activos, cada uno con su concentración.** Por ejemplo, Fertichem trae Nitrógeno 11 %, Fósforo 8 % y Potasio 6 %. En campo se pide el ingrediente ("aplica Magnesio"), no la marca: el mismo ingrediente viene en varios productos comerciales, de distintas marcas y concentraciones, y el ingeniero elige cuál usar. Por eso el catálogo es una **lista de productos** con su composición, y se busca por ingrediente: "Magnesio" encuentra todos los productos que lo traen. No se agrupa por ingrediente, porque un producto con tres ingredientes saldría tres veces.
- **La concentración se guarda como la trae la etiqueta:** un número y su unidad, que puede ser `%` (sin decir la base), `% p/p`, `% p/v`, `% v/v`, `g/L`, `g/kg` o `ml/L`. Donde la equivalencia es exacta, se muestra al lado: g/L ↔ % p/v y g/kg ↔ % p/p (÷ 10 o × 10), y ml/L ↔ % v/v. Por ejemplo, "Fluopyram 500 g/L (50 % p/v)". Entre p/p y p/v no hay equivalencia sin la densidad del producto, que no se registra, así que no se convierte. Un "%" a secas se guarda tal cual: no se deduce si es p/p o p/v. Si alguien sabe la base, edita el producto. Límites: % hasta 100, g/kg y ml/L hasta 1000, g/L hasta 2000 (un líquido denso puede pasar de 1000).
- **Las categorías son del producto, y puede tener varias** (por ejemplo, Foliar y Fertilizante). El ingrediente es solo un nombre que se reutiliza entre productos. Una categoría mal puesta se corrige editando el producto; una categoría que no debía existir se quita de sus productos y se desactiva.
- **El stock y el costo siguen siendo por producto comercial.** Un 50 % y un 100 % no se suman como si fueran lo mismo, y cada uno tiene su precio. El costo no se reparte entre los ingredientes de un producto: no hay forma de saber cuánto del precio de Fertichem es del Nitrógeno.
- **La cantidad de la aplicación es el total usado en ese lote** (no la concentración por cilindro), y es lo que se descuenta del stock. En el formulario el campo pasa a llamarse "Cantidad usada".
- **Solo productos del catálogo.** Si un producto no está, el ingeniero lo crea en "Inventario" y luego registra la aplicación.
- **Costo por lote y por ciclo:** sí se quiere. No se guarda en ninguna tabla: se calcula a partir de lo usado y del precio de cada ingreso (§14, "Costo"). **Solo lo ve el administrador.**
- **No se registran compras ni facturas:** las lleva otra aplicación.
- **El precio por unidad es obligatorio en cada ingreso de stock,** lo registre el admin o un ingeniero, también en el inventario inicial, para que el costo por lote siempre salga completo.
- **Unidades:** la cantidad usada se puede escribir en L o ml para los productos que se miden en volumen, y en kg, g o mg para los que se miden en peso. Se convierte a la medida del producto antes de descontar, por ejemplo 100 g de un producto en KG descuenta 0,1 KG.
- **Puesta en marcha:** el inventario inicial se carga **con un seed de producción** a partir de una tabla, de una vez o por partes (ver "Puesta en marcha"). La app no tiene pantalla para el conteo inicial: un producto creado desde la administración empieza en 0 y su stock entra con los ingresos.

### Reglas

- **Un solo libro de movimientos.** El stock no se guarda como número suelto: es la suma de los movimientos del producto (ingresos, consumos y ajustes). Así el historial siempre cuadra.
- **Unidades:** cada producto se mide en volumen (LT y ml) o en peso (KG, GR y mg). La dosis se puede escribir en cualquier unidad de su mismo tipo y se convierte sola, por ejemplo 250 ml de un producto que se compra en LT descuenta 0,25 LT. El formulario solo ofrece las unidades del tipo del producto.
- **Editar o anular una aplicación** corrige su consumo en la misma transacción, para que el stock no se desfase. Al anularla, su consumo se devuelve al stock (§9, "Anular un registro").
- **La app no bloquea** (§2): si el stock no alcanza, se registra igual, el stock queda en negativo y se marca como alerta para revisarlo.
- **Ajustes de inventario:** el administrador puede corregir el stock tras un conteo físico. Queda como movimiento con su motivo.
- **Los productos se desactivan,** nunca se borran, igual que las acciones.

### Modelo de datos

| Modelo (concepto) | Campos |
|---|---|
| `ProductCategory` (categoría) | id, name (único), active |
| `ActiveIngredient` (ingrediente activo) | id, name (único), active |
| `Product` (producto) | id, name (nombre comercial, único), brand (opcional), unit (L/KG/G, del enum `DoseUnit`), active |
| `ProductIngredient` (composición) | productId, ingredientId (únicos juntos), concentration (opcional, como en la etiqueta), concentrationUnit (PERCENT, PERCENT_WW, PERCENT_WV, PERCENT_VV, G_L, G_KG o ML_L; va siempre que haya concentración), order (el orden en que se escribió). Al menos uno por producto |
| `ProductCategoryLink` (categorías del producto) | productId, categoryId (únicos juntos). Al menos una por producto |
| `ProductGreenhouse` (mínimo por invernadero) | productId, greenhouseId (únicos juntos), minStock |
| `StockMovement` (movimiento) | id, productId, greenhouseId, date, quantity (positiva entra, negativa sale, en la unidad del producto), type (INITIAL/ENTRY/APPLICATION/ADJUSTMENT), unitCost (obligatorio en INITIAL y ENTRY, vacío en los demás), actionLogProductId, reason, userId, createdAt |

El stock de un producto en un invernadero es la suma de sus movimientos con ese `greenhouseId`. La aplicación toma el invernadero del lote de su ciclo. `Product.minStock` se reemplaza por `ProductGreenhouse.minStock`.

`ActionLogProduct` (§8) suma `productId`. El `product` en texto se queda como copia del nombre, igual que `ActionLog.name`.

### Puesta en marcha

Hoy ya hay productos en uso y nada de lo aplicado antes se puede reconstruir. Por eso el inventario empieza con un **conteo inicial**, sin intentar calcular el pasado. Como se hace solo al empezar, no tiene pantalla: se carga con un **seed de producción**. Si el conteo llega por partes (por ejemplo, un encargado a la vez), cada parte se carga con su propia tabla y su fecha.

1. **El día que se empiece a usar, antes de trabajar, se cuenta cada invernadero:** cuánto queda de cada producto, incluidos los envases abiertos (por ejemplo, "Filter: 0,5 LT").
2. **El conteo se pasa a una tabla (CSV),** una fila por producto e invernadero:

   | Invernadero | Producto | Ingrediente activo | Categoría | Concentración | Marca | Unidad | Cantidad | Costo unitario | Stock mínimo |
   |---|---|---|---|---|---|---|---|---|---|
   | Carmen Alto | SunOff | Magnesio | Fertilizante | 50 | Agrovet | L | 10 | 25.00 | 2 |
   | Bungalows | Fertichem | Nitrógeno, Fósforo, Potasio | Foliar, Fertilizante | 11%; 8%; 6% | Chemie | L | 18 | 40.00 | 2 |
   | Bungalows | Verango | Fluopyram | Nematicida | 500 g/L | Bayer | L | 1 | 300.00 | 0.5 |

   - **Invernadero:** el nombre exacto de uno de los del seed (`El Dorado`, `Bungalows` o `Carmen Alto`).
   - **Ingrediente activo:** uno o más, separados por coma, punto y coma o barra ("Nitrógeno, Fósforo, Potasio"). Existentes o nuevos, que el seed crea.
   - **Categoría:** una o más, separadas igual ("Foliar / Fertilizante"). Existentes (`Fertilizante`) o nuevas, que el seed crea.
   - **Concentración y marca:** opcionales (se pueden dejar vacías o quitar las columnas). La concentración va **una por ingrediente y en el mismo orden**, separadas con punto y coma ("11%; 8%; 6%"), cada una como en la etiqueta: "50", "50%", "50% p/v", "500 g/L", "20 g/kg", "10 ml/L". Un número solo o con "%" se guarda como `%` sin base. Con varios ingredientes y sin punto y coma también se separan con coma ("11%, 8%"), pero si llevan decimales con coma hay que usar punto y coma ("2,5%; 3%"). La barra nunca separa, porque es parte de g/L o p/v. Vacía, el producto queda sin concentraciones; un hueco ("10;") deja sin concentración solo a ese ingrediente.
   - **Producto:** el nombre comercial. El mismo nombre en varios invernaderos es el mismo producto, así que sus ingredientes, concentraciones, categorías, marca y unidad deben coincidir en todas sus filas (los nombres pueden ir en otro orden).
   - Cada ingrediente y cada categoría se escribe igual en toda la tabla: "Fósforo" y "fosforo" se toman como un error, para no crear duplicados.
   - **Unidad:** L, KG o G. El costo unitario es por esa unidad, tomado de la última factura (obligatorio, como en cualquier ingreso).
   - Si un producto no está en un invernadero, no lleva fila para él.
3. **Se ejecuta el seed de producción** con la tabla y la fecha del conteo. Crea las categorías, ingredientes activos y productos que falten, el mínimo de cada producto en cada invernadero y un movimiento `INITIAL` por fila, con la fecha del conteo y a nombre del administrador. Requisitos y reglas:
   - El administrador debe existir en `User`: tiene que haber entrado una vez a la web antes de ejecutarlo.
   - Primero valida toda la tabla. Si un nombre de invernadero no coincide, un producto tiene ingredientes, concentraciones, categorías o unidades distintas entre filas, hay más o menos concentraciones que ingredientes, un nombre está escrito de dos formas, o falta un dato, se detiene sin guardar nada e indica la fila que falló.
   - Guarda todo en una transacción. Se puede ejecutar varias veces, una por parte: rechaza la fila de un producto que **ya tiene movimientos en ese invernadero** (su stock ya cambia con ingresos y ajustes), así que cargar dos veces la misma tabla no duplica nada. Un producto ya cargado sí puede entrar a otro invernadero donde aún no tiene stock.
   - Es un script aparte del seed de la plantilla (`prisma/seed.ts`), que sigue sin tocar el inventario: `prisma/seed-inventory.ts`. Desde `api/`:

     ```bash
     pnpm db:seed:inventory <archivo.csv> <fecha YYYY-MM-DD> <email del admin>
     ```

     `prisma/inventory-template.csv` trae los encabezados. El CSV puede venir separado por comas o por punto y coma (como lo exporta Excel), los encabezados no distinguen mayúsculas ni tildes, y los decimales pueden ir con punto o coma. La unidad acepta L, KG o G (también LT y GR). El stock mínimo vacío vale 0.
   - Un producto que ya existe en la app (creado antes desde la administración) se usa tal cual: su unidad, sus ingredientes y sus categorías deben coincidir con la tabla. Si un nombre de producto, ingrediente o categoría solo difiere de uno existente en mayúsculas o tildes, se detiene y pide escribirlo igual, para no crear duplicados.
4. **Desde ese día se registra todo:** cada ingreso y cada aplicación.
5. **Las aplicaciones con fecha anterior al inventario inicial del invernadero del lote no tocan el stock.** Se pueden registrar en el historial del lote, pero no descuentan nada, porque ese consumo ya está reflejado en el conteo. Los ingresos y ajustes tampoco pueden tener fecha anterior al conteo.
6. **Toda otra aplicación descuenta, aunque el stock quede negativo.** Es lo normal cuando el producto se usa antes de que se registre la factura: el stock baja, por ejemplo a −2 L, y vuelve a cuadrar al registrar el ingreso. Un stock negativo avisa que falta registrar un ingreso. Para un producto que no se contó en ese invernadero (o creado después desde la administración) no hay fecha límite. Si se usa antes de su primer ingreso, su costo toma el precio de ese ingreso.
7. **Unas semanas después se cuenta otra vez.** La diferencia con el stock de la app se corrige con un ajuste y muestra si se está dejando de registrar algo.

### Costo

Es un cálculo, no un dato que se guarde: cantidad usada × precio por unidad del producto, tomado de sus ingresos. Si el mismo producto entró a precios distintos, se usa el **costo promedio**, con los ingresos de todos los invernaderos juntos. Por ejemplo, si entró 1 LT a S/ 120 y luego 1 LT a S/ 140, el litro vale S/ 130. El costo de un lote o de un ciclo es la suma de lo que costó cada aplicación que se hizo en él.

La pestaña "Costos" muestra el **gasto total** del rango, el costo **por lote y ciclo**, **por categoría** y **por producto** (con su composición, categorías, cantidad usada y una fila de total). Un producto con varias categorías aparece completo en cada una, así que la tabla por categoría **no lleva total**: lo avisa con una nota. El total sale de la tabla por producto, donde cada producto cuenta una vez. No hay tabla por ingrediente, porque el costo de un producto no se reparte entre sus ingredientes. El detalle de cada ciclo muestra su total y la tabla por producto.

### Pantallas

Las pantallas del administrador (catálogo, detalle del producto y costos) se diseñan **para web, en escritorio**: el administrador las usa desde la computadora. Pueden aprovechar el ancho con tablas y columnas, y en el celular solo tienen que verse bien, sin estar pensadas para él. El formulario de los ingenieros sigue pensado para el celular.

- **Administración, Productos:** el catálogo como **lista de productos**, con su composición ("Nitrógeno 11 % · Fósforo 8 % · Potasio 6 %", "Fluopyram 500 g/L (50 % p/v)"), sus categorías y una columna de stock por invernadero, cada una con su alerta. Se filtra por categoría (muestra los productos que la tienen entre las suyas) y por invernadero, y se busca por producto, cualquiera de sus ingredientes o marca. Desde ahí se crean productos (nombre comercial, marca, una fila por ingrediente con su concentración y la unidad de la etiqueta, una o más categorías, unidad y el mínimo de cada invernadero, sin stock inicial: empiezan en 0). Productos tiene tres sub-pestañas, cada una con su URL: **Catálogo**, **Ingredientes** (con buscador; se crean, se editan y se desactivan, solo con el nombre) y **Categorías** (se agregan y se desactivan). Desde ingredientes y categorías, el número de productos abre el catálogo filtrado.
  - **Paginación:** el catálogo y los ingredientes se muestran de 20 en 20. Los filtros, la búsqueda y la página viajan en la URL (`?q=`, `?categoria=`, `?invernadero=`, `?alertas=1`, `?pagina=`), así que al volver de un producto se sigue en la misma página. La paginación se hace **en el frontend**: la API devuelve todo el catálogo en una llamada y el navegador filtra y corta. Alcanza para decenas de productos y unos cientos, y mantiene los avisos de stock sobre todo el catálogo. **Si algún día son muchos cientos o miles** y la carga se nota lenta (sobre todo en el celular), conviene pasar la paginación al backend: la API recibiría filtros, búsqueda (sin tildes) y página, y devolvería también el conteo de alertas de todo el catálogo, que hoy calcula el navegador.
- **Detalle del producto:** el stock y el mínimo de cada invernadero, el kárdex con su invernadero (filtrable) y los botones "Ingresar stock" (invernadero, cantidad, fecha y precio por unidad) y "Ajustar stock" (invernadero, cantidad y motivo).
- **Formulario de registro (ingenieros):** cuando la acción es de tipo aplicación (`APPLICATION`), el campo "Nombre" de cada producto deja de ser texto libre y pasa a ser un **selector con todos los productos activos del catálogo**, por nombre, con búsqueda por ingrediente, nombre comercial, marca o categoría. Cada opción muestra su composición y el stock que queda **en el invernadero del lote** (por ejemplo, "Bayfolan · 2,5 L"). Los productos sin stock también aparecen, marcados como "Sin stock", porque la app no bloquea (§14, "Reglas"). Los desactivados no aparecen. Al elegir un producto, la unidad de la cantidad solo ofrece las de su tipo (volumen o peso).

### Orden de construcción

1. Catálogo y categorías: modelos, seed y pantalla de administración.
2. Ingresos y movimientos, con el stock calculado y el kárdex.
3. El formulario de aplicación elige el producto del catálogo y descuenta el stock, también al editar.
4. Alertas de stock mínimo y ajustes de inventario.
5. El costo por lote y ciclo, y los reportes: pestaña "Costos" de administración (por rango de fechas) y el costo de cada ciclo en su detalle, solo para el admin. Cada aplicación usa el precio promedio del producto **a la fecha de la aplicación**, así que compras posteriores no cambian el costo de ciclos pasados.

Inventario por invernadero (hecho):

6. ~~Modelo y API: `greenhouseId` en `StockMovement`, `ProductGreenhouse` con el mínimo, stock y alertas por invernadero, aplicaciones que descuentan del invernadero del lote, ingresos y ajustes con invernadero, y alta de producto sin conteo inicial. Con tests. La migración la ejecuta el usuario.~~ (hecho)
7. ~~Formulario de ingenieros: el selector muestra el stock del invernadero del lote.~~ (hecho)
8. ~~Pantallas de administración: lista, detalle, alta, ingreso y ajuste por invernadero.~~ (hecho)
9. ~~Seed de producción del inventario inicial desde el CSV (ver "Puesta en marcha"). Se ejecuta al salir a producción, de una vez o por partes.~~ (hecho; ya se ejecutó en producción)

Composición y categorías por producto:

10. ~~Modelo: `ProductIngredient` (ingredientes con su concentración) y `ProductCategoryLink` (categorías del producto); el ingrediente deja de tener categoría. La migración pasa a cada producto su ingrediente, su concentración y la categoría que tenía su ingrediente. La ejecuta el usuario.~~ (hecho)
11. ~~API, administración, selector del formulario, Costos (por categoría, sin tabla por ingrediente) y seed del inventario inicial con listas de ingredientes, concentraciones y categorías.~~ (hecho)
12. ~~Unidad de la concentración (%, % p/p, % p/v, % v/v, g/L, g/kg, ml/L) con su equivalencia exacta. La migración deja las existentes como `%` sin base. La ejecuta el usuario.~~ (hecho)

### Mejoras para después

## 15. Fertilización con cilindros (pendiente, en preview)

Es un tipo especial de fertilizante, distinto del que ya está en el catálogo, que se compra en sacos de kilos. Cada invernadero tiene **cilindros de 1000 L** conectados a inyectores: Bungalows 9, El Dorado 4 y Carmen Alto 4. En cada cilindro se mezclan fertilizantes distintos, y la mezcla cambia en cada llenado. Al regar se usan varios cilindros a la vez, y los inyectores regulan cuánto sale de cada uno. El preparado sirve para varios lotes: los ingenieros eligen cuáles en cada riego.

El tiempo de riego no se mide. Por ahora tampoco se reparte cuánto recibió cada lote: una aplicación dice, por ejemplo, «se usaron 300 L entre los lotes 1, 2 y 4». Si esto funciona, después se mejora (ver «Para después»).

### Flujo

1. **Productos:** se registran en el catálogo actual (§14), en KG, con la categoría que ya existe **«Fertilizante»**, marcada para los preparados. Como esa categoría también tiene fertilizantes líquidos, el preparado solo ofrece los suyos medidos en peso (KG o G).
2. **Cilindros:** una pantalla por invernadero muestra sus cilindros, cada uno con su preparado y lo que queda, por ejemplo «Cilindro 3 · Nitrato de calcio 20 kg + Sulfato de magnesio 10 kg · quedan 600 L», o «Vacío». Se llega desde la lista de lotes y desde la vista de cada lote del invernadero.
3. **Preparado:** en un cilindro vacío, «Llenar» pide la fecha, los litros de agua (1000 L por defecto) y los productos con sus kilos. Un cilindro con saldo no se vuelve a llenar hasta que se gaste o se descarte su resto.
4. **Aplicación:** «Fertilización» se registra desde la pantalla de cilindros. Pide la fecha, **los lotes regados**, marcados a mano entre los del invernadero que tienen ciclo activo, y por cada cilindro usado **el nivel que marca la varilla** después de regar. El sistema calcula los litros usados de cada cilindro (saldo menos nivel). Cada lote marcado recibe un registro de la acción «Fertilización» en su línea de tiempo, por ejemplo «Fertilización · 300 L entre los lotes 1, 2 y 4 · Cil. 1: 200 L, Cil. 3: 100 L», unido a la aplicación.
5. **Cierre:** el cilindro queda vacío al llegar a 0 L. Si sobra y se bota, o la varilla marca casi nada, «Descartar resto» lo deja vacío.

### Reglas

- **Stock:** los kilos se descuentan del invernadero **al llenar**, porque ese día salen del almacén. Las aplicaciones solo descuentan litros del cilindro.
- **Saldo:** nunca se guarda. Se calcula como los litros preparados menos los aplicados (de aplicaciones no anuladas) y los descartados. El nivel que se escribe no puede ser mayor que el saldo, y el saldo no puede quedar negativo, tampoco al editar.
- **Correcciones:** la aplicación se edita y se anula entera, desde la pantalla de cilindros o desde el registro de cualquiera de sus lotes; anularla devuelve sus litros y anula los registros de todos sus lotes. Un preparado solo se edita o se anula si no tiene aplicaciones vigentes ni se descartó su resto; al anularlo, sus kilos vuelven al stock. Editar, anular y descartar lo hace quien lo registró o el admin.
- **Costo:** como no se sabe cuánto recibió cada lote, el costo de los cilindros **no va a los lotes ni a sus ciclos**. En «Costos» aparece aparte, como «Fertilización por cilindros» de cada invernadero, el día en que se llena, con el precio promedio de cada producto a esa fecha (§14, «Costo»). Lo descartado ya está incluido, porque se cuenta al llenar.
- **Preview:** la acción «Fertilización» se crea desactivada en Plantilla. Mientras siga así, tampoco aparece la pantalla de cilindros. Se activa cuando esté lista para producción.

### Cambios técnicos previstos

- `Greenhouse.cylinders`: cuántos cilindros tiene. La migración pone 9, 4 y 4.
- `Mix` (preparado: invernadero, número de cilindro, fecha, litros de agua, quién lo llenó, descarte y anulación) y `MixProduct` (producto y kilos, con su `StockMovement` de tipo `MIX`).
- `MixApplication` (invernadero, fecha, quién la registró, notas y anulación), `MixApplicationCylinder` (preparado y litros usados) y `ActionLog.mixApplicationId` para los registros de sus lotes, con el tipo de detalle `MIX_APPLICATION`.
- `CostsService` suma los movimientos `MIX` al invernadero, sin lote ni ciclo.
- Vista 3D: definir qué animación usa la acción.

### Orden de construcción

Se trabaja en la rama `feat/fertilization-x` y se junta con `main` cuando el piloto en preview salga bien. Cada fase se tacha al terminarla.

Antes se construyó un preparado por lote (fases de la primera versión, ya hechas en la rama). Como la rama no está en `main`, el modelo se rehace sin migrar datos: se reusan `MixProduct`, los movimientos `MIX`, la marca `forMixes`, el saldo calculado, «Descartar resto», la anulación, el bloqueo `FOR UPDATE` y el formulario de productos.

1. ~~**Modelo y migración:** `Greenhouse.cylinders`; `Mix` pasa de `cycleId` a `greenhouseId` + `cylinder`; `MixApplication` y `MixApplicationCylinder`; `ActionLog.mixApplicationId` en lugar de `mixId` y `mixLiters`. La migración rehace las tablas de la primera versión y la ejecuta el usuario.~~ (hecho) Migración `20261209120000_mix_cylinders`: borra los preparados y los registros de «Fertilización» de la primera versión (con su historial y sus movimientos `MIX`) y pone 9, 4 y 4 cilindros. `MixApplicationCylinder` guarda los litros usados de cada cilindro, no el nivel. El seed crea los invernaderos con sus cilindros.
2. ~~**API de cilindros y preparados:** listar los cilindros del invernadero con su preparado y saldo, llenar (un cilindro con saldo no se llena), editar, anular y descartar. Con tests.~~ (hecho) Rutas: `GET greenhouses/:id/cylinders` (cada cilindro con su llenado actual, los anteriores, los lotes con ciclo activo y si la acción está activa), `GET greenhouses/:id/mix-products`, `POST greenhouses/:id/mixes`, `GET/PATCH mixes/:id`, `POST mixes/:id/discard` y `POST mixes/:id/void`. El llenado actual de un cilindro es el último no anulado; se muestra mientras le quede saldo. Llenar bloquea el invernadero (`FOR UPDATE`) para que dos llenados del mismo cilindro no pasen a la vez, y la fecha no puede ser anterior al llenado previo.
3. ~~**API de aplicaciones:** registrar (lotes con ciclo activo del invernadero, niveles por cilindro, saldo con `FOR UPDATE`, un registro por lote), editar, anular y restaurar la aplicación entera. Historial de cambios en los registros de sus lotes. Con tests.~~ (hecho) Rutas: `GET/POST greenhouses/:id/mix-applications`, `GET/PATCH mix-applications/:id`, `POST mix-applications/:id/void` y `/restore`. La API recibe los litros usados de cada cilindro; el formulario los calcula con el nivel de la varilla. Un cilindro que ya se volvió a llenar no da más litros, pero una edición puede mantener o bajar los suyos. Al editar, el lote que sale pierde su registro y el que entra recibe uno; los que quedan guardan en su historial la fecha y la aplicación (litros, cilindros y lotes). Los registros de una fertilización no se crean, editan, anulan ni restauran desde el lote.
4. ~~**Costos:** los movimientos `MIX` van al invernadero, sin lote ni ciclo, aparte en las tablas de «Costos». Con tests.~~ (hecho) El informe suma `cylinders` (por invernadero: total y llenados) al total general, a productos y a categorías; el costo de un ciclo ya no los incluye.
5. ~~**Pantalla de cilindros (web):** tarjetas por cilindro, «Llenar», editar, anular y «Descartar resto»; accesos desde la lista de lotes y la vista del lote. La sección «Preparados» de la vista del lote se quita.~~ (hecho) Rutas `/greenhouses/:id/cylinders`, `/greenhouses/:id/cylinders/:n/fill` y `/mixes/:id/edit`. «Llenar» propone 1000 L; si el cilindro todavía tiene mezcla, el formulario lo dice en vez de abrirse. Los llenados usados, descartados, anulados o reemplazados quedan plegados en «Llenados anteriores». El botón «Cilindros» de cada invernadero en la lista de lotes y el acceso en la vista del lote solo aparecen con la acción activa. «Fertilización» ya no se ofrece en el formulario de registro del lote.
6. ~~**Formulario de aplicación y línea de tiempo (web):** fecha, lotes marcados y nivel por cilindro, con los litros que salen y lo que queda. La línea de tiempo, el detalle del registro y el historial muestran la aplicación con sus lotes y cilindros. «Fertilización» deja de aparecer en el formulario de registro del lote.~~ (hecho) Rutas `/greenhouses/:id/fertilizations/new` y `/fertilizations/:id/edit`. «Registrar fertilización» pide el nivel de la varilla de cada cilindro con mezcla y muestra los litros que salen y el total; al editar se corrigen los litros directamente, porque el nivel ya cambió. La pantalla de cilindros lista las fertilizaciones (las últimas 50) con editar, anular y restaurar, y cada lote enlaza a su registro. En el lote, el registro muestra «300 L entre los lotes 1, 2 y 4» y «Cil. 1: 200 L, Cil. 3: 100 L», y enlaza a los cilindros; no se edita desde ahí. «Descartar resto» lo puede usar cualquiera que trabaje en el invernadero, no solo quien llenó el cilindro, porque los cilindros son compartidos; editar y anular siguen siendo del autor o de un admin.
7. **Administración y vista 3D:** el kárdex muestra los movimientos `MIX` con su cilindro. Definir y hacer la animación de la acción en la vista 3D.
8. **Piloto en preview:** activar la acción en Plantilla, probar el flujo completo en un invernadero (llenar, aplicar a varios lotes por partes, editar, anular y descartar) y revisar stock y costos. Si todo está bien, juntar con `main`.

### Para después

- Repartir los litros y el costo entre los lotes de cada aplicación, por ejemplo por área del lote, con un ajuste a mano cuando un lote recibió más tiempo. Así cada ciclo tendría su costo de fertilización.
