/**
 * Lots the farm calls by a name instead of "Lote N". Fixed here: the farm will
 * not add more, so it needs no field in the database.
 */
const LOT_NAMES: Record<string, Record<number, string>> = {
  Bungalows: { 13: 'Extensión 1', 14: 'Extensión 3' },
};

interface NamedLot {
  number: number;
  greenhouse: { name: string };
}

/** Its name, if the farm gives it one. */
export function lotName(lot: NamedLot): string | null {
  return LOT_NAMES[lot.greenhouse.name]?.[lot.number] ?? null;
}

/** "Lote 3", or its name ("Extensión 1"). */
export function lotLabel(lot: NamedLot): string {
  return lotName(lot) ?? `Lote ${lot.number}`;
}

/** "lote 3", or its name, inside a sentence. */
export function lotNoun(lot: NamedLot): string {
  return lotName(lot) ?? `lote ${lot.number}`;
}
