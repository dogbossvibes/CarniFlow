import { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity } from 'react-native';
import { C } from '@/constants/colors';
import { haptic } from '@/lib/haptics';
import { setSignup } from '@/services/trainingsService';
import { useTrainingsT } from './i18n';
import { applySignup, signupAction, type MyPlan } from './model';
import { ts } from './styles';

/** Anmelden / Warteliste / Abmelden für einen Termin. Ändert nur über plan_signup_set. */
export function SignupButton({ plan, onChange, onError }: {
  plan: MyPlan;
  onChange: (next: MyPlan) => void;
  onError: (message: string) => void;
}) {
  const t = useTrainingsT();
  const [busy, setBusy] = useState(false);
  const action = signupAction(plan);
  if (action === 'none' || action === 'closed') return null;
  const join = action !== 'leave';
  const label = action === 'join' ? t('join') : action === 'waitlist' ? t('waitlist')
    : plan.signup.myStatus === 'wait' ? t('leaveWait') : t('leave');

  const press = async () => {
    setBusy(true);
    const res = await setSignup(plan.planId, join);
    setBusy(false);
    if ('error' in res) {
      haptic.error();
      onError(res.error === 'closed' ? t('signupClosed') : t('signupFailed'));
      return;
    }
    if (join) haptic.success(); else haptic.light();
    onChange(applySignup(plan, res.status));
  };

  return (
    <TouchableOpacity style={join && action === 'join' ? ts.btn : ts.btnGhost} onPress={() => void press()} disabled={busy}
      accessibilityRole="button" accessibilityLabel={`${label}: ${plan.title}`} testID={`signup-${plan.planId}`}>
      {busy ? <ActivityIndicator size="small" color={join && action === 'join' ? C.accentText : C.muted} />
        : <Text style={join && action === 'join' ? ts.btnTxt : ts.btnGhostTxt}>{label}</Text>}
    </TouchableOpacity>
  );
}
