import { Alert, Linking } from 'react-native';
import { openLink } from '@/lib/openLink';

jest.mock('@/i18n', () => ({ translate: (k: string) => k }));

describe('openLink', () => {
  let alertSpy: jest.SpyInstance;
  let openSpy: jest.SpyInstance;
  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    openSpy = jest.spyOn(Linking, 'openURL');
  });
  afterEach(() => { alertSpy.mockRestore(); openSpy.mockRestore(); });

  it('öffnet den Link ohne Hinweis', async () => {
    openSpy.mockResolvedValueOnce(true);
    await expect(openLink('https://anyvo.app/agb')).resolves.toBe(true);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('kein Browser: Hinweis mit Adresse statt unbehandeltem Fehler', async () => {
    openSpy.mockRejectedValueOnce(new Error('Unable to open URL: https://anyvo.app/agb'));
    await expect(openLink('https://anyvo.app/agb')).resolves.toBe(false);
    expect(alertSpy).toHaveBeenCalledWith('knowledge.source.openFailed', 'https://anyvo.app/agb');
  });

  it('Telefonnummer ohne «tel:» im Hinweis', async () => {
    openSpy.mockRejectedValueOnce(new Error('no dialer'));
    await openLink('tel:+41790000000');
    expect(alertSpy).toHaveBeenCalledWith('knowledge.source.openFailed', '+41790000000');
  });
});
