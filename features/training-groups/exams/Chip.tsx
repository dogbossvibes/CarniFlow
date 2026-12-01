import { Text, TouchableOpacity } from 'react-native';
import { C } from '@/constants/colors';

/** Auswahl-Chip wie in der Startliste der Trainingstage. */
export function Chip({ label, on, onPress, testID, disabled }: { label: string; on: boolean; onPress: () => void; testID?: string; disabled?: boolean }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: on, disabled: !!disabled }} testID={testID} disabled={disabled} onPress={onPress}
      style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 20, borderWidth: 1, opacity: disabled ? 0.5 : 1,
        borderColor: on ? C.trackPrimary : C.trackBorder, backgroundColor: on ? 'rgba(0,255,204,0.12)' : C.trackCard }}>
      <Text style={{ color: on ? C.trackPrimary : C.trackText, fontWeight: on ? '700' : '400' }}>{label}</Text>
    </TouchableOpacity>
  );
}
