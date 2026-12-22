import { ROLE_LABELS } from '@resolveai/shared';
import { NativeSelectOption } from '@/components/ui/native-select';

export function RoleOptions() {
  return Object.entries(ROLE_LABELS).map(([role, label]) => (
    <NativeSelectOption key={role} value={role}>
      {label}
    </NativeSelectOption>
  ));
}
