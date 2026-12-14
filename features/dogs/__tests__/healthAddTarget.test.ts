import { healthAddTarget, healthPickerChoices } from '../healthAddTarget';

describe('Gesundheitsakte › Verlauf: Erfassen je Filter', () => {
  it('öffnet bei einem Typ-Filter direkt das passende Formular', () => {
    expect(healthAddTarget('vet')).toEqual({ type: 'form', action: 'vet' });
    expect(healthAddTarget('vaccination')).toEqual({ type: 'form', action: 'vaccination' });
    expect(healthAddTarget('medication')).toEqual({ type: 'form', action: 'medication' });
    expect(healthAddTarget('weight')).toEqual({ type: 'form', action: 'weight' });
    expect(healthAddTarget('parasite')).toEqual({ type: 'form', action: 'parasite' });
  });

  it('fragt bei «Alle» und «Erkrankungen» zuerst nach der Art', () => {
    expect(healthAddTarget('all')).toEqual({ type: 'picker', group: 'all' });
    expect(healthAddTarget('condition_group')).toEqual({ type: 'picker', group: 'condition' });
  });

  it('leitet Läufigkeit auf die bestehende Läufigkeits-Erfassung, Dokumente bekommen keinen Knopf', () => {
    expect(healthAddTarget('heat')).toEqual({ type: 'heat' });
    expect(healthAddTarget('document')).toBeNull();
  });

  it('zeigt Läufigkeit in der Auswahl nur bei Hündinnen und nie den Notfall', () => {
    expect(healthPickerChoices('all', false)).not.toContain('heat');
    expect(healthPickerChoices('all', true)).toContain('heat');
    expect(healthPickerChoices('all', true)).not.toContain('emergency' as never);
    expect(healthPickerChoices('condition', true)).toEqual(['allergy', 'intolerance', 'diagnosis']);
  });
});
