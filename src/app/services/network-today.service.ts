import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { getAuth } from 'firebase/auth';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../environments/environment';

export interface TodayReachOut {
  contactId: string;
  name: string;
  title: string;
  company: string;
  email: string;
  kind: 'quiet' | 'opened_no_reply';
  days: number;
  /** "last talked 41 days ago" / "opened your last email, no reply". */
  reason: string;
  /** A short note in the user's voice; empty without Network. */
  draftPreview: string;
}

export interface TodayPerson {
  contactId: string;
  name: string;
  title: string;
  company: string;
  email: string;
  status: string;
  important: boolean;
  dateAdded: string | null;
}

/** A local business suggested on Today (todd-backend networkTodaySuggestions.service.js). */
export interface TodaySuggestion {
  placeId: string;
  name: string;
  category: string;
  city: string;
  state: string;
  address: string;
  website: string;
  domain: string;
  phone: string;
  rating: number | null;
  ratingCount: number | null;
  /** "Bakery in Tacoma, like 4 of your contacts". */
  why: string;
  savedContactId: string | null;
}

export interface TodaySuggestions {
  /** off = no Network plan (hide); no_profile = show the hint; empty = nothing new today. */
  status: 'off' | 'no_profile' | 'ready' | 'empty';
  items: TodaySuggestion[];
  hint?: string;
  hintUrl?: string;
}

export interface NetworkToday {
  date: string;
  reachOut: TodayReachOut[];
  firstEmails: TodayPerson[];
  firstEmailsTotal: number;
  addedToday: TodayPerson[];
  counts: { total: number; needAttention: number; noEmail: number; important: number; addedToday: number; repliesThisWeek: number; };
  computedAt: string;
  suggestions?: TodaySuggestions;
}

/**
 * Network's Today (`/api/network/today`, todd-backend networkToday.service.js):
 * only Network's things - who to reach out to, first emails, contacts added
 * today. The iPhone app's Today screen reads the same answer.
 */
/** Longest Today waits for /network/today before showing "didn't load" (never a spinner forever). */
export const TODAY_LOAD_TIMEOUT_MS = 15000;

@Injectable( { providedIn: 'root' } )
export class NetworkTodayService {
  private readonly http = inject( HttpClient );
  private readonly base = `${environment.backendURL}/network/today`;

  async load (): Promise<NetworkToday> {
    const user = getAuth().currentUser;
    if ( !user ) throw new Error( 'Please sign in again.' );
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
    const response = await firstValueFrom( this.http.get<{ data: NetworkToday; }>( this.base, {
      params: { tz },
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    } ).pipe( timeout( TODAY_LOAD_TIMEOUT_MS ) ) );
    return response.data;
  }

  /** "Save to Network": the business becomes a contact. */
  async saveSuggestion ( placeId: string ): Promise<string> {
    const response = await firstValueFrom( this.http.post<{ data: { contactId: string; }; }>(
      `${this.base}/suggestions/${encodeURIComponent( placeId )}/save`, {}, { headers: await this.headers() } ) );
    return response.data.contactId;
  }

  /** "Skip": never suggested again. */
  async skipSuggestion ( placeId: string ): Promise<void> {
    await firstValueFrom( this.http.post( `${this.base}/suggestions/${encodeURIComponent( placeId )}/skip`, {}, { headers: await this.headers() } ) );
  }

  private async headers (): Promise<Record<string, string>> {
    const user = getAuth().currentUser;
    if ( !user ) throw new Error( 'Please sign in again.' );
    return { Authorization: `Bearer ${await user.getIdToken()}` };
  }
}
