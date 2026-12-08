import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { dismissAction, showWebAlert, WebAlertHost, type WebAlertRequest } from '../webAlert';


const req = (buttons: WebAlertRequest['buttons'], cancelable = true, onDismiss?: () => void): WebAlertRequest =>
  ({ id: 1, title: 'T', buttons, cancelable, onDismiss });

describe('Rückfragen im Browser', () => {
  it('daneben tippen gilt als Abbrechen', () => {
    const cancel = jest.fn(), ok = jest.fn();
    dismissAction(req([{ text: 'Abbrechen', style: 'cancel', onPress: cancel }, { text: 'Absagen', style: 'destructive', onPress: ok }]))!();
    expect(cancel).toHaveBeenCalled();
    expect(ok).not.toHaveBeenCalled();
  });
  it('ohne Abbrechen-Knopf und nicht abbrechbar: daneben tippen schliesst nicht', () => {
    expect(dismissAction(req([{ text: 'A' }, { text: 'B' }], false))).toBeNull();
  });

  it('zeigt alle Knöpfe (auch mehr als drei) und führt nur den gewählten aus', () => {
    const picks = [jest.fn(), jest.fn(), jest.fn(), jest.fn()];
    let tree!: ReactTestRenderer;
    act(() => { tree = renderer.create(<WebAlertHost />); });
    act(() => { showWebAlert('Mitglied', undefined, [
      { text: 'Zur Organisator:in machen', onPress: picks[0] }, { text: 'Platz geben', onPress: picks[1] },
      { text: 'Entfernen', style: 'destructive', onPress: picks[2] }, { text: 'Abbrechen', style: 'cancel', onPress: picks[3] },
    ]); });
    const buttons = tree.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith('web-alert-button-') && typeof n.props.onPress === 'function');
    expect(buttons).toHaveLength(4);
    act(() => { buttons[2].props.onPress(); });
    expect(picks[2]).toHaveBeenCalledTimes(1);
    expect(picks[0]).not.toHaveBeenCalled();
    expect(tree.root.findAll(n => n.props.testID === 'web-alert')).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('ohne Knöpfe: ein OK-Knopf', () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = renderer.create(<WebAlertHost />); });
    act(() => { showWebAlert('Gespeichert'); });
    const buttons = tree.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith('web-alert-button-') && typeof n.props.onPress === 'function');
    expect(buttons).toHaveLength(1);
    act(() => { buttons[0].props.onPress(); });
    act(() => tree.unmount());
  });
});
