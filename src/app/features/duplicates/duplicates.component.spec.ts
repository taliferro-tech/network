import { toPairView } from './duplicates.component';
import { contactEmails, importUpdate } from '../../services/network-data.service';
import { dealToText } from '../../shared/contact-tools/contact-tools.component';
import { dealAmount, formatUsd } from '../pipeline/pipeline.component';

describe( 'Possible duplicates', () => {
  it( 'shows each side with its role, emails, phones and dates', () => {
    const view = toPairView( {
      id: 'a__b', reason: 'Same email',
      a: { id: 'a', name: 'Ada L', company: 'Engines', title: 'CEO', status: 'Proposal', emails: ['ada@x.com'], phones: ['206-555-0142'], dateAdded: '2026-05-01T12:00:00Z', lastContacted: null },
      b: { id: 'b', name: 'Ada', company: '', title: '', status: '', emails: ['ada@x.com'], phones: [], dateAdded: null, lastContacted: null },
    } );
    expect( view.ids ).toEqual( ['a', 'b'] );
    expect( view.a.lines ).toEqual( ['CEO · Engines', 'ada@x.com', '206-555-0142', 'Stage: Proposal', 'Added May 1, 2026'] );
    expect( view.b.lines ).toEqual( ['ada@x.com'] );
  } );
} );

describe( 'CSV import against existing contacts', () => {
  it( 'reads every email, lowercased', () => {
    expect( contactEmails( { emailAddresses: [{ emailAddress: ' Ada@X.com ' }] } as any ) ).toEqual( ['ada@x.com'] );
  } );

  it( 'updates only what the row adds, never emails or the id', () => {
    const patch = importUpdate( { id: 'z', firstName: 'Ada', lastName: '', emailAddresses: [{ emailAddress: 'a@x.com' }], profession: 'CEO' } as any );
    expect( Object.keys( patch ).sort() ).toEqual( ['firstName', 'lastUpdated', 'profession'] );
  } );
} );

describe( 'Deal values', () => {
  it( 'reads typed amounts and formats totals', () => {
    expect( dealToText( '$12,500' ) ).toBe( '12500' );
    expect( dealToText( '' ) ).toBe( '' );
    expect( dealToText( 'lots' ) ).toBe( '' );
    expect( dealAmount( { dealValue: 4000 } as any ) ).toBe( 4000 );
    expect( dealAmount( {} as any ) ).toBe( 0 );
    expect( formatUsd( 12500 ) ).toBe( '$12,500' );
  } );
} );
