import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { getAuth } from 'firebase/auth';
import { firstValueFrom, timeout } from 'rxjs';
import { ToddProfile } from '@taliferro/ui/platform/profile-choices.model';
import { environment } from '../../environments/environment';

/**
 * The shared in-app profile API (todd-backend/functions/profileRoutes.js):
 * the same `GET/PATCH /api/profile` and `DELETE /api/account` network-ios's
 * TODDProfileKit uses, authenticated with the signed-in user's Firebase ID
 * token rather than any client-side Firestore write.
 */
const ATTEMPT_MS = 6000;

@Injectable( { providedIn: 'root' } )
export class ProfileApiService {
  constructor ( private readonly http: HttpClient ) { }

  /**
   * Two tries of six seconds each, then a plain error: the daily check sat
   * on "Loading your profile…" for 13 seconds with no request ever reaching
   * the server (2026-11-30; it loads in under a second otherwise).
   */
  async load (): Promise<ToddProfile> {
    try {
      return await this.loadOnce( false );
    } catch {
      try {
        return await this.loadOnce( true );
      } catch ( error: any ) {
        if ( error?.status ) throw error;
        throw new Error( 'Your profile didn\u2019t load. Tap Try again.' );
      }
    }
  }

  private async loadOnce ( freshToken: boolean ): Promise<ToddProfile> {
    const response = await firstValueFrom( this.http.get<{ profile: ToddProfile }>(
      `${environment.backendURL}/profile`, { headers: await this.headers( freshToken ) } ).pipe( timeout( ATTEMPT_MS ) ) );
    return response.profile;
  }

  async save ( profile: ToddProfile ): Promise<ToddProfile> {
    const { email: _email, ...editable } = profile;
    const response = await firstValueFrom( this.http.patch<{ profile: ToddProfile }>(
      `${environment.backendURL}/profile`, { profile: editable }, { headers: await this.headers() } ) );
    return response.profile;
  }

  /** Permanently deletes the account server-side; the caller then signs out. */
  async deleteAccount (): Promise<void> {
    await firstValueFrom( this.http.delete( `${environment.backendURL}/account`, { headers: await this.headers() } ) );
  }

  private async headers ( freshToken = false ): Promise<Record<string, string>> {
    const user = getAuth().currentUser;
    if ( !user ) throw new Error( 'Please sign in again.' );
    // getIdToken() has no time limit of its own; never let it hold the page.
    const token = await Promise.race( [
      user.getIdToken( freshToken ),
      new Promise<never>( ( _resolve, reject ) => setTimeout( () => reject( new Error( 'Sign-in is taking too long.' ) ), ATTEMPT_MS ) ),
    ] );
    return { Authorization: `Bearer ${token}` };
  }
}
