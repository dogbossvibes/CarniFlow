import type { TrainingPlan } from '@/types/trainingPlan';
import type { TrainerUmfrage } from '@/types/umfrage';
import { nextTraining, type MyTrainings, type TrainingItem } from '@/features/trainings/model';

// Seite «Meine Trainer:in» (11.12.2026): bündelt, was heute verstreut liegt
// (Pläne unter Profil › Trainer, Umfragen unter Profil › Einladungen, Trainings im Start-Widget).
// Reine Auswahl aus bestehenden Daten; nichts wird geschrieben.

export interface MyTrainerView {
  plans: TrainingPlan[];
  openPolls: TrainerUmfrage[];
  /** Nächstes Training aus allen Gruppen (Gruppen-Termine haben keine Trainer-Zuordnung). */
  next: TrainingItem | null;
}

export function buildMyTrainerView(trainerId: string, input: {
  plans: readonly TrainingPlan[] | null;
  polls: readonly TrainerUmfrage[] | null;
  trainings: MyTrainings | null;
  nowMs: number;
}): MyTrainerView {
  return {
    plans: (input.plans ?? []).filter(p => p.trainer_id === trainerId),
    openPolls: (input.polls ?? []).filter(p => p.trainer_id === trainerId && p.status === 'offen'),
    next: input.trainings ? nextTraining(input.trainings.items, input.nowMs) : null,
  };
}
