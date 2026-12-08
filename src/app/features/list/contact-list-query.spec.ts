import { convertToParamMap } from '@angular/router';
import { contactListQuery } from './contact-list-query';

describe( 'contactListQuery (Search in Network, 12-07)', () => {
  it( 'reads ?q=, else ?query=, trimmed', () => {
    expect( contactListQuery( convertToParamMap( { q: '  The Verge ' } ) ) ).toBe( 'The Verge' );
    expect( contactListQuery( convertToParamMap( { query: 'Jo Lee' } ) ) ).toBe( 'Jo Lee' );
    expect( contactListQuery( convertToParamMap( { q: 'Acme', query: 'Other' } ) ) ).toBe( 'Acme' );
  } );
  it( 'is empty without either', () => {
    expect( contactListQuery( convertToParamMap( {} ) ) ).toBe( '' );
  } );
} );
