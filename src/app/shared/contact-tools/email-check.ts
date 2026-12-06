import { Contact } from '../../models/contact.model';

/**
 * What a contact's email check says, in plain words. Mirrors the server's
 * emailCheckLabels.js (todd-backend/functions) word for word, so the web
 * contact page and the iPhone app read the same: the nightly / import
 * verdict already saved on each address, never a new check.
 */
export interface EmailCheck { email: string; state: 'ok' | 'unconfirmed' | 'blocked' | 'unchecked'; label: string; }

const yes = ( v: unknown ): boolean => v === true || String( v ?? '' ).trim().toLowerCase() === 'yes';
const text = ( v: unknown ): string => String( v ?? '' ).trim();

/** Why an address can't be emailed, as the phrase after "Can't email: ". */
export function blockedReasonText ( reason: unknown, raw?: any ): string {
  const value = text( reason ).toLowerCase();
  const r = raw && typeof raw === 'object' ? raw : {};
  if ( value === 'no_engagement' ) return 'the last 10 emails got no opens, clicks or replies';
  if ( value === 'asked_to_stop' || value.includes( 'unsubscribe' ) ) return 'they asked not to be emailed';
  if ( yes( r.domain?.disposable ) || yes( r.disposable ) || value.includes( 'disposable' ) ) return 'a throwaway address';
  if ( value.endsWith( ':unknown' ) || value === 'unknown' ) return "couldn't be confirmed";
  if ( value.endsWith( ':invalid' ) || value === 'invalid' ) return "the mailbox doesn't exist";
  return 'the address bounced';
}

/** Checked, but the mailbox couldn't be fully confirmed: risky / unknown, a shared inbox or a catch-all domain. */
export function isUnconfirmed ( e: any ): boolean {
  const verdict = text( e?.verdict ).toLowerCase();
  if ( verdict === 'risky' || verdict === 'unknown' ) return true;
  const raw = e?.sendgridValidation && typeof e.sendgridValidation === 'object' ? e.sendgridValidation : {};
  const status = text( raw.status ).toLowerCase();
  if ( status === 'risky' || status === 'unknown' ) return true;
  return yes( raw.account?.role ) || yes( raw.role ) || yes( raw.domain?.acceptAll ) || yes( raw.acceptAll ) || yes( raw.accept_all );
}

export function emailChecks ( c: Contact ): EmailCheck[] {
  const contact: any = c || {};
  const list: any[] = Array.isArray( contact.emailAddresses ) ? contact.emailAddresses : [];
  return list.filter( ( e ) => e && text( e.emailAddress ) ).map( ( e ) => {
    const email = text( e.emailAddress );
    const d = e.dateChecked ? new Date( e.dateChecked ) : null;
    const day = d && !isNaN( d.getTime() ) ? d.toLocaleDateString( 'en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' } ) : '';
    const flatBlocked = contact.emailBlocked === true && text( contact.email ).toLowerCase() === email.toLowerCase();
    if ( e.blocked === true || flatBlocked ) {
      const raw = e.sendgridValidation || contact.lastSendgridValidation || null;
      return { email, state: 'blocked' as const, label: `Can't email: ${ blockedReasonText( e.blockedReason || contact.emailBlockedReason, raw ) }` };
    }
    if ( e.checked === true ) {
      if ( isUnconfirmed( e ) ) {
        return { email, state: 'unconfirmed' as const, label: `Checked${ day ? ` ${ day }` : '' } · can't be fully confirmed (shared inbox or catch-all)` };
      }
      return { email, state: 'ok' as const, label: `Checked${ day ? ` ${ day }` : '' }` };
    }
    return { email, state: 'unchecked' as const, label: 'Not checked yet. Addresses are checked overnight.' };
  } );
}
