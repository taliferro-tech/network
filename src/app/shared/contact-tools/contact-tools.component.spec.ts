import { emailChecks } from './contact-tools.component';
import { CONTACT_ANGLES, angleLabel } from '../contact-angle/contact-angle';

describe( 'contact tools', () => {
  it( 'reads each address from the nightly check, nothing new', () => {
    const checks = emailChecks( { id: 'c', firstName: 'Matt', lastName: 'M', emailAddresses: [
      { emailAddress: 'a@x.com', checked: true, dateChecked: '2026-11-20T18:00:00Z' },
      { emailAddress: 'b@x.com', blocked: true, blockedReason: 'bouncer:invalid' },
      { emailAddress: 'c@x.com' },
    ] } as any );
    expect( checks.map( ( c ) => c.state ) ).toEqual( ['ok', 'blocked', 'unchecked'] );
    expect( checks[1].label ).toBe( "Can't email: the mailbox doesn't exist" );
    expect( checks[2].label ).toContain( 'overnight' );
  } );

  it( 'shows a risky or catch-all address as checked but not fully confirmed', () => {
    const checks = emailChecks( { id: 'c', firstName: 'Matt', lastName: 'M', emailAddresses: [
      { emailAddress: 'r@x.com', checked: true, dateChecked: '2026-12-05T18:00:00Z', verdict: 'risky' },
      { emailAddress: 'any@x.com', checked: true, dateChecked: '2026-12-05T18:00:00Z', sendgridValidation: { status: 'deliverable', domain: { acceptAll: 'yes' } } },
      { emailAddress: 't@x.com', blocked: true, blockedReason: 'bouncer:invalid', sendgridValidation: { domain: { disposable: 'yes' } } },
    ] } as any );
    expect( checks.map( ( c ) => c.state ) ).toEqual( ['unconfirmed', 'unconfirmed', 'blocked'] );
    expect( checks[0].label ).toBe( "Checked Dec 5 · can't be fully confirmed (shared inbox or catch-all)" );
    expect( checks[2].label ).toBe( "Can't email: a throwaway address" );
  } );

  it( 'angles match the server keys and label', () => {
    expect( CONTACT_ANGLES.map( ( a ) => a.key ) ).toEqual( ['client', 'partner', 'investor', 'referral', 'advisor', 'vendor', 'hire', 'press', 'other'] );
    expect( angleLabel( 'advisor' ) ).toBe( 'Advisor' );
    expect( angleLabel( '' ) ).toBe( '' );
  } );
} );
