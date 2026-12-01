import { workspaceIdWithFallback } from './network-auth.service';

describe( 'workspace id lookup never hangs a page (daily check 2026-12-01)', () => {
  let fetchSpy: jasmine.Spy;
  beforeEach( () => {
    fetchSpy = spyOn( window, 'fetch' ).and.resolveTo( new Response( JSON.stringify( { success: true, data: { tenantId: 'workspace-from-server' } } ), { status: 200 } ) );
  } );

  it( 'uses Firestore when it answers', async () => {
    const out = await workspaceIdWithFallback( 'uid-1', async () => 'workspace-1', async () => 'token', 'https://api' );
    expect( out ).toEqual( { tenantId: 'workspace-1', sure: true } );
    expect( fetchSpy ).not.toHaveBeenCalled();
  } );

  it( 'asks the server when Firestore fails', async () => {
    const out = await workspaceIdWithFallback( 'uid-1', async () => { throw new Error( 'offline' ); }, async () => 'token', 'https://api' );
    expect( out ).toEqual( { tenantId: 'workspace-from-server', sure: true } );
    expect( fetchSpy.calls.mostRecent().args[0] ).toBe( 'https://api/account/workspace' );
  } );

  it( 'asks the server when Firestore stalls past 4 seconds', async () => {
    jasmine.clock().install();
    const pending = workspaceIdWithFallback( 'uid-1', () => new Promise<string>( () => undefined ), async () => 'token', 'https://api' );
    jasmine.clock().tick( 4001 );
    jasmine.clock().uninstall();
    expect( await pending ).toEqual( { tenantId: 'workspace-from-server', sure: true } );
  } );

  it( 'neither answers: the uid, marked not sure (not cached)', async () => {
    fetchSpy.and.rejectWith( new Error( 'down' ) );
    const out = await workspaceIdWithFallback( 'uid-1', async () => { throw new Error( 'offline' ); }, async () => 'token', 'https://api' );
    expect( out ).toEqual( { tenantId: 'uid-1', sure: false } );
  } );
} );
