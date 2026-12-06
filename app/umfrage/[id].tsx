import { useLocalSearchParams } from 'expo-router';
import { PollScreen } from '@/features/umfrage/PollScreen';

// Terminumfrage (Antworten, Übersicht, Festlegen, Warteliste) — Trainer Hub Stufe 2.
export default function UmfrageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PollScreen umfrageId={String(id ?? '')} />;
}
