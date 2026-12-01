import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { NEVER, of } from 'rxjs';

import { ProfileApiService } from './profile-api.service';

describe( 'ProfileApiService.load: never stuck on "Loading your profile…" (daily check, 2026-11-30)', () => {
  let http: jasmine.SpyObj<HttpClient>;
  let service: ProfileApiService;

  beforeEach( () => {
    http = jasmine.createSpyObj<HttpClient>( 'HttpClient', ['get'] );
    TestBed.configureTestingModule( { providers: [ProfileApiService, { provide: HttpClient, useValue: http }] } );
    service = TestBed.inject( ProfileApiService );
    spyOn( service as any, 'headers' ).and.resolveTo( { Authorization: 'Bearer t' } );
  } );

  it( 'tries again when the first request never answers', fakeAsync( () => {
    http.get.and.returnValues( NEVER as any, of( { profile: { name: 'Ty' } } ) as any );
    let result: any;
    service.load().then( ( profile ) => ( result = profile ) );
    tick( 6001 );
    flush();
    expect( http.get ).toHaveBeenCalledTimes( 2 );
    expect( result ).toEqual( { name: 'Ty' } );
  } ) );

  it( 'says it didn’t load after two silent tries', fakeAsync( () => {
    http.get.and.returnValue( NEVER as any );
    let message = '';
    service.load().catch( ( error ) => ( message = error.message ) );
    tick( 12002 );
    flush();
    expect( message ).toContain( 'didn’t load' );
  } ) );
} );
