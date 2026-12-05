// Sentry REACT-NATIVE-A: Auf Android wirft `recorder.uri`, wenn der native
// Recorder schon freigegeben ist. Abbrechen/Stoppen dürfen dann nicht hängen
// bleiben (Aufnahme-Status muss zurückgesetzt werden) und nicht werfen.
import TestRenderer, { act } from 'react-test-renderer';
import { useVoiceRecorder } from '@/features/voice/hooks/useVoiceRecorder';
import { useVoiceStore } from '@/features/voice/store/voiceStore';

const mockDelete = jest.fn(async (_uri: string | null) => {});
const mockReleasedRecorder = {
  stop: jest.fn(async () => {}),
  get uri(): string { throw new Error('Cannot use shared object that was already released'); },
};

jest.mock('expo-audio', () => ({
  useAudioRecorder: () => mockReleasedRecorder,
  RecordingPresets: { HIGH_QUALITY: {} },
}));
jest.mock('@/features/voice/services/voiceRecordingService', () => ({
  requestMicrophonePermission: jest.fn(async () => true),
  enableRecordingMode: jest.fn(async () => {}),
  disableRecordingMode: jest.fn(async () => {}),
  deleteLocalRecording: (uri: string | null) => mockDelete(uri),
}));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));

function mount() {
  let api!: ReturnType<typeof useVoiceRecorder>;
  function Probe() { api = useVoiceRecorder(); return null; }
  act(() => { TestRenderer.create(<Probe />); });
  return () => api;
}

describe('useVoiceRecorder mit freigegebenem Recorder', () => {
  beforeEach(() => { mockDelete.mockClear(); act(() => { useVoiceStore.getState().startRecording(); }); });

  it('cancel wirft nicht und setzt die Aufnahme zurück', async () => {
    const api = mount();
    await act(async () => { await expect(api().cancel()).resolves.toBeUndefined(); });
    expect(mockDelete).toHaveBeenCalledWith(null);
    expect(useVoiceStore.getState().isRecording).toBe(false);
  });

  it('stop wirft nicht und beendet die Aufnahme ohne Datei', async () => {
    const api = mount();
    let res: { uri: string | null } | undefined;
    await act(async () => { res = await api().stop(); });
    expect(res?.uri).toBeNull();
    expect(useVoiceStore.getState().isRecording).toBe(false);
  });
});
