import { buildTodayView } from './today.component';
import { NetworkToday } from '../../services/network-today.service';
import { isSystemCheckContact } from '../../shared/system-check-contact';

const base: NetworkToday = {
  date: '2026-12-05',
  reachOut: [{ contactId: 'a', name: 'Ann Lee', title: 'CFO', company: 'Acme', email: 'a@acme.com', kind: 'quiet', days: 41, reason: 'last talked 41 days ago', draftPreview: 'Hi Ann, '.repeat( 30 ) }],
  firstEmails: [{ contactId: 'b', name: 'Bo Diaz', title: '', company: '', email: 'bo@x.com', status: '', important: false, dateAdded: null }],
  firstEmailsTotal: 4,
  addedToday: [{ contactId: 'c', name: 'Cy Park', title: '', company: 'Initech', email: '', status: '', important: true, dateAdded: null }],
  counts: { total: 120, needAttention: 30, noEmail: 7, important: 3, addedToday: 1, repliesThisWeek: 2 },
  computedAt: '',
};

describe( 'buildTodayView', () => {
  it( 'builds tiles in the handoff order and tints', () => {
    const v = buildTodayView( base );
    expect( v.tiles.map( ( t ) => [t.label, t.value, t.tint] ) ).toEqual( [
      ['Need attention', 30, 'red'], ['Added today', 1, 'green'], ['Replies this week', 2, 'blue'], ['No email', 7, 'amber'],
    ] );
  } );

  it( 'numbers rows, shortens drafts and counts the rest of the first emails', () => {
    const v = buildTodayView( base );
    expect( v.reachOut[0].number ).toBe( 1 );
    expect( v.reachOut[0].line ).toBe( 'CFO · Acme · last talked 41 days ago' );
    expect( v.reachOut[0].snippet.length ).toBeLessThanOrEqual( 140 );
    expect( v.firstEmails[0].line ).toBe( 'bo@x.com' );
    expect( v.firstEmailsMore ).toBe( 3 );
    expect( v.addedToday[0] ).toEqual( jasmine.objectContaining( { chip: 'Important', chipTint: 'gold', line: 'Initech' } ) );
  } );

  it( 'shows suggestions only when there are some, or the profile hint', () => {
    expect( buildTodayView( base ).suggestions ).toBe( 'off' );
    expect( buildTodayView( { ...base, suggestions: { status: 'off', items: [] } } ).suggestions ).toBe( 'off' );
    expect( buildTodayView( { ...base, suggestions: { status: 'no_profile', items: [], hint: 'Add your city' } } ).suggestions ).toBe( 'hint' );
    const v = buildTodayView( { ...base, suggestions: { status: 'ready', items: [{
      placeId: 'p1', name: 'Bread Co', category: 'Bakery', city: 'Tacoma', state: 'WA', address: '', website: 'https://bread.com',
      domain: 'bread.com', phone: '', rating: 4.6, ratingCount: 10, why: 'Bakery in Tacoma, like 4 of your contacts', savedContactId: null,
    }] } } );
    expect( v.suggestions ).toBe( 'list' );
    expect( v.suggested[0] ).toEqual( jasmine.objectContaining( { name: 'Bread Co', line: 'Bakery · Tacoma, WA · bread.com', contactId: null } ) );
  } );

  it( 'writes the date from the server day, not the browser clock', () => {
    expect( buildTodayView( base ).dateLine ).toContain( '5' );
  } );
} );

describe( 'isSystemCheckContact', () => {
  it( 'matches only the system-check record', () => {
    expect( isSystemCheckContact( { id: 'x', emailAddresses: [{ emailAddress: ' System-Check@16ahead.com ' }] } ) ).toBeTrue();
    expect( isSystemCheckContact( { id: 'system-check-bot' } ) ).toBeTrue();
    expect( isSystemCheckContact( { id: 'x', emailAddresses: [{ emailAddress: 'ty@16ahead.com' }] } ) ).toBeFalse();
  } );
} );
