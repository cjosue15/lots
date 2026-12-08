import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { DetailType, PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
});

const {
  NONE,
  APPLICATION,
  IRRIGATION,
  IRRIGATION_MIX,
  SPRAY,
  PEST_CHECK,
  FERTILIZER_EVAL,
  MIX_APPLICATION,
} = DetailType;

/**
 * `code` links the action to its 3D animation (web farm-map/scene/workers).
 * `inactive` creates it turned off in Plantilla; the seed never changes it later.
 */
type ActionSeed = [code: string, name: string, detailType: DetailType, inactive?: boolean];

/** `cylinders`: fertilizer cylinders on its injectors (PLAN §15). */
const GREENHOUSES: [name: string, lots: number, cylinders: number][] = [
  ['El Dorado', 3, 4],
  ['Bungalows', 12, 9],
  ['Carmen Alto', 9, 4],
];

/**
 * In order. A cycle starts by removing the previous crop, so that phase comes
 * first, and ends with Fin de cosecha.
 */
const PHASES: [name: string, actions: ActionSeed[]][] = [
  [
    'Retiro del cultivo anterior',
    [
      ['nematicida-cierre', 'Aplicar nematicida por riego', APPLICATION],
      ['arrancar-planta', 'Arrancar la planta de raíz', NONE],
      ['cortar-raiz', 'Cortar la raíz y botarla', NONE],
      ['secar-planta', 'Dejar secar la planta', NONE],
      [
        'bajar-planta',
        'Retirar los pepinillos amarillos (fruto) y bajar la planta fuera del lote',
        NONE,
      ],
    ],
  ],
  [
    'Limpieza del campo',
    [
      ['recoger-mush', 'Recoger el plástico mush', NONE],
      ['recoger-cintas', 'Recoger las cintas de riego por goteo', NONE],
    ],
  ],
  [
    'Preparación del suelo',
    [
      ['poner-guano', 'Poner guano en líneas y camellones', NONE],
      ['remover-tierra', 'Remover la tierra y mezclar el guano', NONE],
      ['hacer-huecos', 'Hacer huecos en la línea e incorporar la broza', NONE],
      ['tapar-huecos', 'Tapar los huecos con 15 cm de tierra', NONE],
    ],
  ],
  [
    'Instalación',
    [
      ['instalar-cinta', 'Instalar la cinta de riego con goteros', NONE],
      ['colocar-mush', 'Colocar el plástico mush', NONE],
      ['nematicida-instalacion', 'Aplicar nematicida por riego', APPLICATION],
    ],
  ],
  [
    'Descomposición',
    [
      [
        'regar-interdiario',
        'Regar interdiario para descomponer el guano y la broza',
        IRRIGATION,
      ],
    ],
  ],
  [
    'Plantines',
    [
      ['recibir-plantines', 'Recibir los plantines', NONE],
      ['trasplantar', 'Trasplantar', NONE],
    ],
  ],
  [
    'Crecimiento',
    [
      ['crecimiento', 'Crecimiento', NONE],
      ['iniciar-tutorado', 'Iniciar el tutorado', NONE],
    ],
  ],
  [
    'Producción',
    [
      [
        'fertilizante-produccion',
        'Aplicar fertilizante de producción',
        APPLICATION,
      ],
      ['evaluar-fertilizantes', 'Evaluar fertilizantes', FERTILIZER_EVAL],
      ['cosecha', 'Iniciar la cosecha', NONE],
      ['en-cosecha', 'En cosecha', NONE],
    ],
  ],
  ['Fin de cosecha', [['fin-cosecha', 'Terminar la cosecha', NONE]]],
];

const GENERAL_ACTIONS: ActionSeed[] = [
  ['revision-plagas', 'Revisión de plagas y enfermedades', PEST_CHECK],
  // Irrigation with products mixed in (enmiendas): they take stock like an application.
  ['riego', 'Riego', IRRIGATION_MIX],
  // Sprayed products, picked by type (a category): always «fumigación».
  ['fumigacion', 'Fumigación', SPRAY],
  // Was «Riego y registro de humedad» until Riego got its own action.
  ['riego-humedad', 'Registro de humedad', IRRIGATION],
  ['control-calidad', 'Control de calidad', NONE],
  // Daily or every other day from Crecimiento on: it doesn't move the phase.
  ['limpiar-planta', 'Limpiar la planta', NONE],
  // Applies liters of a mix prepared for the lot (PLAN §15). In preview: off until it is ready.
  ['fertilizacion', 'Fertilización', MIX_APPLICATION, true],
];

/** Initial product categories (PLAN §14); the admin can add more. */
const PRODUCT_CATEGORIES = ['Fertilizante'];

/** The category of the products mixes are prepared with (PLAN §15): the existing Fertilizante. */
const MIX_CATEGORY = 'Fertilizante';

/**
 * Creates the action if it does not exist yet (phaseId can be null, so no
 * upsert); an existing one only gets its code.
 */
async function ensureAction(
  phaseId: string | null,
  [code, name, detailType, inactive]: ActionSeed,
  order: number,
) {
  // By code first, so actions renamed later are not created again.
  if (await prisma.action.findUnique({ where: { code } })) return;
  const existing = await prisma.action.findFirst({ where: { phaseId, name } });
  if (existing) {
    await prisma.action.update({ where: { id: existing.id }, data: { code } });
  } else {
    await prisma.action.create({
      data: { phaseId, name, code, order, detailType, active: !inactive },
    });
  }
}

async function main() {
  for (const [name, lotCount, cylinders] of GREENHOUSES) {
    const greenhouse = await prisma.greenhouse.upsert({
      where: { name },
      update: {},
      create: { name, cylinders },
    });
    for (let number = 1; number <= lotCount; number++) {
      await prisma.lot.upsert({
        where: { greenhouseId_number: { greenhouseId: greenhouse.id, number } },
        update: {},
        create: { greenhouseId: greenhouse.id, number },
      });
    }
  }

  for (const [index, [name, actions]] of PHASES.entries()) {
    const phase = await prisma.phase.upsert({
      where: { order: index + 1 },
      update: { name },
      create: { order: index + 1, name },
    });
    for (const [i, action] of actions.entries()) {
      await ensureAction(phase.id, action, i + 1);
    }
  }

  for (const [i, action] of GENERAL_ACTIONS.entries()) {
    await ensureAction(null, action, i + 1);
  }

  for (const name of PRODUCT_CATEGORIES) {
    await prisma.productCategory.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  // Marked by flag, not by name, so the admin can rename it.
  if (!(await prisma.productCategory.findFirst({ where: { forMixes: true } }))) {
    await prisma.productCategory.upsert({
      where: { name: MIX_CATEGORY },
      update: { forMixes: true },
      create: { name: MIX_CATEGORY, forMixes: true },
    });
  }

  console.log('Seed completed');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
