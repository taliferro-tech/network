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
    expect( checks[1].label ).toBe( "Can't email: bouncer:invalid" );
    expect( checks[2].label ).toContain( 'overnight' );
  } );

  it( 'angles match the server keys and label', () => {
    expect( CONTACT_ANGLES.map( ( a ) => a.key ) ).toEqual( ['client', 'partner', 'investor', 'referral', 'advisor', 'vendor', 'hire', 'press', 'other'] );
    expect( angleLabel( 'advisor' ) ).toBe( 'Advisor' );
    expect( angleLabel( '' ) ).toBe( '' );
  } );
} );
