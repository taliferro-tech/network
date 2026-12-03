import { importedAngle, normalizeAngle } from './contact-angle';
import { matchCsvHeaders } from '../field-match/field-match.component';

describe( 'CSV import angle column (2026-12-02)', () => {
  it( 'keeps allowed keys and labels, any case', () => {
    expect( normalizeAngle( 'Investor' ) ).toBe( 'investor' );
    expect( normalizeAngle( '  PARTNER ' ) ).toBe( 'partner' );
    expect( normalizeAngle( 'Referral source' ) ).toBe( 'referral' );
    expect( normalizeAngle( 'vendor' ) ).toBe( 'vendor' );
  } );

  it( 'maps synonyms', () => {
    expect( [ 'VC', 'funder' ].map( normalizeAngle ) ).toEqual( [ 'investor', 'investor' ] );
    expect( [ 'Customer', 'prospect', 'Lead' ].map( normalizeAngle ) ).toEqual( [ 'client', 'client', 'client' ] );
    expect( [ 'recruit', 'Candidate' ].map( normalizeAngle ) ).toEqual( [ 'hire', 'hire' ] );
    expect( [ 'Journalist', 'media' ].map( normalizeAngle ) ).toEqual( [ 'press', 'press' ] );
  } );

  it( 'empty sets nothing; anything else is other', () => {
    expect( normalizeAngle( '' ) ).toBe( '' );
    expect( normalizeAngle( '   ' ) ).toBe( '' );
    expect( normalizeAngle( undefined ) ).toBe( '' );
    expect( normalizeAngle( 'Old college friend' ) ).toBe( 'other' );
  } );

  it( 'importedAngle: unknown value kept as the note unless the row has one', () => {
    expect( importedAngle( 'Old college friend' ) ).toEqual( { angle: 'other', angleNote: 'Old college friend' } );
    expect( importedAngle( 'Old college friend', 'met at Expo' ) ).toEqual( { angle: 'other', angleNote: 'met at Expo' } );
    expect( importedAngle( 'other' ) ).toEqual( { angle: 'other' } );
    expect( importedAngle( 'VC', '' ) ).toEqual( { angle: 'investor' } );
    expect( importedAngle( '', '' ) ).toEqual( {} );
    expect( importedAngle( '', 'just a note' ) ).toEqual( { angleNote: 'just a note' } );
  } );

  it( 'auto-matches common angle headers', () => {
    for ( const header of [ 'Angle', 'Relationship', 'Type of Contact', 'contact type' ] ) {
      expect( matchCsvHeaders( [ 'Email', header ] ).mapping['angle'] ).toBe( header );
    }
    const { mapping } = matchCsvHeaders( [ 'Email', 'Angle', 'Angle Note' ] );
    expect( mapping ).toEqual( { emailAddress: 'Email', angle: 'Angle', angleNote: 'Angle Note' } );
  } );
} );
