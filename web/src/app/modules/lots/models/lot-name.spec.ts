import { lotLabel, lotName, lotNoun } from './lot-name';

describe('lot names', () => {
  const bungalows = (number: number) => ({ number, greenhouse: { name: 'Bungalows' } });

  it('names the extensions of Bungalows', () => {
    expect(lotLabel(bungalows(13))).toBe('Extensión 1');
    expect(lotNoun(bungalows(14))).toBe('Extensión 3');
  });

  it('keeps the number for every other lot', () => {
    expect(lotName(bungalows(12))).toBeNull();
    expect(lotLabel(bungalows(2))).toBe('Lote 2');
    expect(lotNoun({ number: 13, greenhouse: { name: 'El Dorado' } })).toBe('lote 13');
  });
});
