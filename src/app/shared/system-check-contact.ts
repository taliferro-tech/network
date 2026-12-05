/**
 * The daily click-through's test identity (todd-backend
 * scripts/create-system-check-user.js) belongs to the master workspace, so a
 * contact record for it can turn up there. It is never one of the user's
 * people: the backend leaves it out of /network/contact-rows, /stats, /cards
 * and /today, and pages that read Firestore directly drop it with this.
 */
const SYSTEM_CHECK_EMAIL = 'system-check@16ahead.com';
const SYSTEM_CHECK_ID = 'system-check-bot';

export function isSystemCheckContact ( contact: { id?: string; emailAddresses?: { emailAddress?: string; }[]; } | null | undefined ): boolean {
  if ( !contact ) return false;
  if ( contact.id === SYSTEM_CHECK_ID ) return true;
  return ( contact.emailAddresses || [] ).some( ( e ) => ( e?.emailAddress || '' ).trim().toLowerCase() === SYSTEM_CHECK_EMAIL );
}
