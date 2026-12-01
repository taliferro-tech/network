/**
 * Why a contact is in Network (Ty, 2026-12-01). Saved on the contact as `angle` (+ optional `angleNote`); every
 * personal draft the Marketing Assistant writes follows it (backend emailDrafting.service CONTACT_ANGLES - keep
 * the keys in step).
 */
export const CONTACT_ANGLES: { key: string; label: string; hint: string }[] = [
  { key: 'client', label: 'Client', hint: 'Could buy from you' },
  { key: 'partner', label: 'Partner', hint: 'Could work with you' },
  { key: 'investor', label: 'Investor', hint: 'Could invest' },
  { key: 'referral', label: 'Referral source', hint: 'Could introduce you' },
  { key: 'advisor', label: 'Advisor', hint: 'Lawyer, accountant, consultant' },
  { key: 'vendor', label: 'Vendor', hint: 'You might buy from them' },
  { key: 'hire', label: 'Hire', hint: 'You want them on the team' },
  { key: 'press', label: 'Press', hint: 'Could write about you' },
  { key: 'other', label: 'Other', hint: 'Say why in the note' },
];

export function angleLabel ( key?: string | null ): string {
  return CONTACT_ANGLES.find( ( a ) => a.key === key )?.label || '';
}
