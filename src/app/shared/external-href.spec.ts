import { toExternalHref } from './external-href';

describe( 'toExternalHref', () => {
  it( 'adds https:// to bare domains so they never resolve inside the app', () => {
    expect( toExternalHref( 'kaldiscoffee.com' ) ).toBe( 'https://kaldiscoffee.com/' );
    expect( toExternalHref( ' www.kaldiscoffee.com/about ' ) ).toBe( 'https://www.kaldiscoffee.com/about' );
    expect( toExternalHref( '//bread.com' ) ).toBe( 'https://bread.com/' );
  } );

  it( 'keeps http and https links', () => {
    expect( toExternalHref( 'https://bread.com/menu?x=1' ) ).toBe( 'https://bread.com/menu?x=1' );
    expect( toExternalHref( 'HTTP://Bread.com' ) ).toBe( 'http://bread.com/' );
  } );

  it( 'returns empty for values that are not websites', () => {
    for ( const value of ['', '   ', 'N/A', 'none', 'Kaldis Coffee', 'javascript:alert(1)', 'mailto:a@b.com', 'localhost', 'https://', 'http://bread', 'ftp://bread.com', null, undefined, 42] ) {
      expect( toExternalHref( value ) ).withContext( String( value ) ).toBe( '' );
    }
  } );
} );
