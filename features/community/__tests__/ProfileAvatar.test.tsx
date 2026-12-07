import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { ProfileAvatar } from '../ProfileAvatar';

jest.mock('expo-image', () => ({ Image: 'ExpoImage' }));

function render(el: React.ReactElement): ReactTestRenderer {
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(el); });
  return r;
}

describe('ProfileAvatar', () => {
  it('zeigt ohne Bild die Initiale wie bisher', () => {
    const r = render(<ProfileAvatar label="L" />);
    expect(r.root.findAllByType('ExpoImage' as never)).toHaveLength(0);
    expect(r.root.findByType(Text).props.children).toBe('L');
  });

  it('zeigt das Bild mit stabilem Cache-Schlüssel', () => {
    const r = render(<ProfileAvatar label="L" photo={{ uri: 'https://x/a?token=1', cacheKey: 'u/1.jpg' }} />);
    const img = r.root.findByType('ExpoImage' as never);
    expect(img.props.source).toEqual({ uri: 'https://x/a?token=1', cacheKey: 'u/1.jpg' });
    expect(r.root.findAllByType(Text)).toHaveLength(0);
  });

  it('fällt bei Ladefehler auf die Initiale zurück', () => {
    const r = render(<ProfileAvatar label="L" photo={{ uri: 'https://x/a', cacheKey: 'u/1.jpg' }} />);
    act(() => { r.root.findByType('ExpoImage' as never).props.onError(); });
    expect(r.root.findAllByType('ExpoImage' as never)).toHaveLength(0);
    expect(r.root.findByType(Text).props.children).toBe('L');
  });
});
