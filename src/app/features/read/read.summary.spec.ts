import { buildContactSummary } from './read.component';
import { Contact } from '../../models/contact.model';

const NOW = Date.parse( '2026-12-05T20:00:00Z' );
const contact = ( extra: Record<string, unknown> = {} ) => ( { id: 'c1', firstName: 'Jordan', lastName: 'Lee', emailAddresses: [{ emailAddress: 'jordan@example.com' }], ...extra } as unknown as Contact );

describe( 'buildContactSummary', () => {
  it( 'imported with an email and no history: send a first email', () => {
    const s = buildContactSummary( contact( { importBatchId: 'b1', dateAdded: '2026-12-01T00:00:00Z', lastContacted: '2026-12-01T00:00:00Z' } ), NOW );
    expect( s.nextStep?.title ).toBe( 'Send a first email' );
    expect( s.nextStep?.reason ).toBe( 'Next step · No contact yet' );
    expect( s.chips.map( ( c ) => c.label ) ).toEqual( ['No activity yet', 'Imported'] );
    expect( s.strip.map( ( i ) => i.value ) ).toEqual( ['—', 'No activity', '—', 'Import'] );
  } );

  it( 'quiet for 30+ days: follow up', () => {
    const s = buildContactSummary( contact( { dateAdded: '2026-01-01T00:00:00Z', lastContacted: '2026-10-01T00:00:00Z' } ), NOW );
    expect( s.nextStep?.title ).toBe( 'Send a follow-up' );
    expect( s.chips.length ).toBe( 0 );
  } );

  it( 'no email: find one, no Email button', () => {
    const s = buildContactSummary( contact( { emailAddresses: [] } ), NOW );
    expect( s.nextStep?.canEmail ).toBeFalse();
  } );
} );
