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

/** Words a CSV "Angle" column may use for an angle key (compared lower-case, trimmed). */
const ANGLE_SYNONYMS: Record<string, string> = {
  vc: 'investor', funder: 'investor',
  customer: 'client', prospect: 'client', lead: 'client',
  recruit: 'hire', candidate: 'hire',
  journalist: 'press', media: 'press',
};

/**
 * Turns an imported angle value into an angle key: a key or label (any case), or a synonym (vc -> investor,
 * customer -> client, candidate -> hire, journalist -> press). Anything else non-empty is 'other'; empty is ''.
 */
export function normalizeAngle ( raw: unknown ): string {
  const value = String( raw ?? '' ).trim().toLowerCase();
  if ( !value ) return '';
  const known = CONTACT_ANGLES.find( ( a ) => a.key === value || a.label.toLowerCase() === value );
  if ( known ) return known.key;
  return ANGLE_SYNONYMS[value] || 'other';
}

/**
 * The angle/angleNote an imported row sets. Empty angle sets no angle (a note alone still goes in). An
 * unrecognised angle becomes 'other' with the raw value kept as the note when the row has no note of its own.
 */
export function importedAngle ( rawAngle: unknown, rawNote?: unknown ): { angle?: string; angleNote?: string } {
  const out: { angle?: string; angleNote?: string } = {};
  const angle = normalizeAngle( rawAngle );
  const note = String( rawNote ?? '' ).trim();
  if ( angle ) out.angle = angle;
  if ( note ) out.angleNote = note;
  else if ( angle === 'other' && String( rawAngle ?? '' ).trim().toLowerCase() !== 'other' ) out.angleNote = String( rawAngle ).trim();
  return out;
}
