import { caseVariants, escapeLike, searchTerms } from './like.js';

describe('arama yardımcıları', () => {
  it('LIKE joker karakterlerini (% _ \\) harfiyen aranacak şekilde kaçışlar', () => {
    expect(escapeLike('%50')).toBe('\\%50');
    expect(escapeLike('a_b')).toBe('a\\_b');
    expect(escapeLike('c:\\yol')).toBe('c:\\\\yol');
    expect(escapeLike('düz metin')).toBe('düz metin');
  });

  it('Türkçe harflerin büyük ve küçük yazılışlarını üretir', () => {
    expect(caseVariants('ışık')).toEqual(expect.arrayContaining(['ışık', 'IŞIK', 'Işık']));
    expect(caseVariants('İNCE')).toEqual(expect.arrayContaining(['ince', 'İNCE', 'İnce']));
    expect(caseVariants('IPHONE')).toContain('iphone');
    expect(caseVariants('%50')).toEqual(['\\%50']);
  });

  it('metni kelimelere böler, boşlukları atar, en fazla 5 kelime alır', () => {
    expect(searchTerms('  ayşe   çalışan ')).toEqual(['ayşe', 'çalışan']);
    expect(searchTerms(undefined)).toEqual([]);
    expect(searchTerms('a b c d e f g')).toHaveLength(5);
  });
});
