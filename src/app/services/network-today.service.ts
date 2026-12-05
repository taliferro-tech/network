import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { getAuth } from 'firebase/auth';
import { firstValueFrom } from 'rxjs';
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

export interface NetworkToday {
  date: string;
  reachOut: TodayReachOut[];
  firstEmails: TodayPerson[];
  firstEmailsTotal: number;
  addedToday: TodayPerson[];
  counts: { total: number; needAttention: number; noEmail: number; important: number; addedToday: number; repliesThisWeek: number; };
  computedAt: string;
}

/**
 * Network's Today (`/api/network/today`, todd-backend networkToday.service.js):
 * only Network's things - who to reach out to, first emails, contacts added
 * today. The iPhone app's Today screen reads the same answer.
 */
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
    } ) );
    return response.data;
  }
}
