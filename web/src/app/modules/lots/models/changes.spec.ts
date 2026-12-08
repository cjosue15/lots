import { describeChange } from './changes';

describe('describeChange', () => {
  it('formats dates, details, phases and empty values', () => {
    expect(
      describeChange([
        { field: 'date', before: '2026-11-20', after: '2026-11-21' },
        { field: 'details', before: null, after: { product: 'Urea', dose: 2, doseUnit: 'MG' } },
        { field: 'phase', before: '2. Preparación del suelo', after: null },
        { field: 'notes', before: 'Algo', after: null },
      ]),
    ).toEqual([
      { label: 'Fecha', before: '20 nov 2026', after: '21 nov 2026', wasEmpty: false },
      { label: 'Producto', before: 'Vacío', after: 'Urea', wasEmpty: true },
      { label: 'Dosis', before: 'Vacío', after: '2 mg', wasEmpty: true },
      { label: 'Fase', before: '2. Preparación del suelo', after: 'Sin fase', wasEmpty: false },
      { label: 'Notas', before: 'Algo', after: 'Vacío', wasEmpty: false },
    ]);
  });

  it('shows the product lists before and after', () => {
    const urea = { productId: null, product: 'Urea', dose: 2, doseUnit: 'MG', method: null };
    expect(
      describeChange([
        { field: 'products', before: [], after: [urea, { ...urea, product: 'Bayfolan' }] },
      ]),
    ).toEqual([
      { label: 'Productos', before: 'Vacío', after: 'Urea: 2 mg; Bayfolan: 2 mg', wasEmpty: true },
    ]);
  });

  it('shows a change of dose unit as a change of dose', () => {
    expect(
      describeChange([
        {
          field: 'details',
          before: { dose: 2, doseUnit: 'ML' },
          after: { dose: 2, doseUnit: 'MG' },
        },
      ]),
    ).toEqual([{ label: 'Dosis', before: '2 ml', after: '2 mg', wasEmpty: false }]);
  });

  it('shows only the detail fields that changed', () => {
    expect(
      describeChange([
        {
          field: 'details',
          before: { result: 'Sin plagas', chemicalApplied: true },
          after: { result: 'Sin plagas', chemicalApplied: false },
        },
      ]),
    ).toEqual([{ label: '¿Se aplicó químico?', before: 'Sí', after: 'No', wasEmpty: false }]);
  });

  it('shows a restore as the void it undid', () => {
    const [line] = describeChange([
      {
        field: 'voided',
        before: { at: '2026-11-27T15:00:00.000Z', reason: 'Lote equivocado', user: 'Ana' },
        after: null,
      },
    ]);
    expect(line.label).toBe('Estado');
    expect(line.before).toMatch(/^Anulado por Ana, .+ · Motivo: Lote equivocado$/);
    expect(line.after).toBe('Restaurado');
    expect(line.wasEmpty).toBe(false);
  });

  it('shows a change of the application', () => {
    expect(
      describeChange([
        {
          field: 'mix',
          before: { liters: 300, cylinders: [{ cylinder: 1, liters: 300 }], lots: [1, 2] },
          after: { liters: 250, cylinders: [{ cylinder: 1, liters: 250 }], lots: [1] },
        },
      ]),
    ).toEqual([
      {
        label: 'Aplicación',
        before: '300 L entre los lotes 1 y 2 · Cil. 1: 300 L',
        after: '250 L en el lote 1 · Cil. 1: 250 L',
        wasEmpty: false,
      },
    ]);
  });
});
