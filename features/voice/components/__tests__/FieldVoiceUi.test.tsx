import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { VoiceControlCard, VoiceEndConfirm } from '../FieldVoiceUi';

type Pressable = { props: { onPress: () => void } };
const byId = (tree: ReactTestRenderer, id: string) => (tree.root as unknown as { findByProps: (p: object) => Pressable }).findByProps({ testID: id });

describe('Sprachsteuerung: Anzeige', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('Rückfrage: nach 5 s ohne Antwort geht es weiter (onCancel), Antippen beendet', () => {
    const onConfirm = jest.fn(), onCancel = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<VoiceEndConfirm visible title="Lauf beenden?" onConfirm={onConfirm} onCancel={onCancel} />); });
    act(() => byId(tree, 'voice-end-confirm-yes').props.onPress());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(4999));
    expect(onCancel).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(onCancel).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('Rückfrage unsichtbar: kein Zeitablauf', () => {
    const onCancel = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<VoiceEndConfirm visible={false} title="x" onConfirm={jest.fn()} onCancel={onCancel} />); });
    act(() => jest.advanceTimersByTime(10_000));
    expect(onCancel).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('Karte zeigt die Befehle der Aufnahme und schaltet', () => {
    const onChange = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<VoiceControlCard mode="run" value={false} onChange={onChange} />); });
    const text = JSON.stringify(tree.toJSON());
    for (const w of ['Pause', 'Weiter', 'Wie weit?', '«Stopp» + «Ja»']) expect(text).toContain(w);
    expect(text).not.toContain('Winkel links');
    const sw = (tree.root as unknown as { findByProps: (p: object) => { props: { onValueChange: (v: boolean) => void } } }).findByProps({ testID: 'voice-control-card-switch' });
    act(() => sw.props.onValueChange(true));
    expect(onChange).toHaveBeenCalledWith(true);
    act(() => tree.unmount());
  });

  it('Karte fehlt ohne Spracherkennung im App-Build', () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<VoiceControlCard mode="trail" value={false} onChange={jest.fn()} available={false} />); });
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });
});
