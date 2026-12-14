import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Linking, Text } from 'react-native';
import { OfficialRegistrySection } from '../OfficialRegistrySection';
import type { RegistryDraft } from '@/features/dogs/registry';

jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/Input', () => ({ Input: () => null }));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' ');
const draft = (countryCode: RegistryDraft['countryCode']): RegistryDraft => ({ countryCode, registryType: null, registryName: '', registrationNumber: '' } as RegistryDraft);
afterEach(() => { act(() => node.unmount()); jest.restoreAllMocks(); });

it('points Swiss dogs to animundo for the official ePetCard', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  act(() => { node = TestRenderer.create(<OfficialRegistrySection value={draft('CH')} onChange={() => undefined} />); });
  expect(text()).toContain('officialRegistration.animundoTitle');
  const link = node.root.find(n => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function');
  await act(async () => { await link.props.onPress(); });
  expect(open).toHaveBeenCalledWith('https://www.animundo.ch/');
});

it.each(['DE', 'AT', 'OTHER', null] as const)('shows no animundo hint for %s', (country) => {
  act(() => { node = TestRenderer.create(<OfficialRegistrySection value={draft(country as RegistryDraft['countryCode'])} onChange={() => undefined} />); });
  expect(text()).not.toContain('officialRegistration.animundo');
});
