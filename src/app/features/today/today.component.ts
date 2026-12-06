import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { NetworkAuthService } from '../../services/network-auth.service';
import { NetworkToday, NetworkTodayService } from '../../services/network-today.service';

import { SaPreloaderComponent } from '../../shared/sa-preloader/sa-preloader.component';
export interface TodayTile { label: string; value: number; detail: string; tint: string; }
export interface TodayRow { contactId: string; number: number; name: string; line: string; snippet: string; chip: string; chipTint: string; }
export interface TodayView {
  dateLine: string;
  tiles: TodayTile[];
  reachOut: TodayRow[];
  firstEmails: TodayRow[];
  firstEmailsMore: number;
  addedToday: TodayRow[];
}

const plural = ( n: number, one: string, many: string ) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const role = ( title: string, company: string ) => [title, company].filter( Boolean ).join( ' · ' );
const snippet = ( text: string ) => {
  const clean = ( text || '' ).replace( /\s+/g, ' ' ).trim();
  return clean.length > 140 ? `${clean.slice( 0, 137 ).trimEnd()}…` : clean;
};

/** Everything the page shows, worked out once per load (no work in the template). */
export function buildTodayView ( today: NetworkToday, now = new Date() ): TodayView {
  const c = today.counts;
  const [y, m, d] = ( today.date || '' ).split( '-' ).map( Number );
  const day = y && m && d ? new Date( y, m - 1, d ) : now;
  return {
    dateLine: day.toLocaleDateString( undefined, { weekday: 'long', month: 'long', day: 'numeric' } ),
    tiles: [
      { label: 'Need attention', value: c.needAttention, detail: 'not contacted in a month', tint: 'red' },
      { label: 'Added today', value: c.addedToday, detail: plural( c.total, 'contact in all', 'contacts in all' ), tint: 'green' },
      { label: 'Replies this week', value: c.repliesThisWeek, detail: 'from your emails', tint: 'blue' },
      { label: 'No email', value: c.noEmail, detail: 'can’t be reached yet', tint: 'amber' },
    ],
    reachOut: today.reachOut.map( ( item, i ) => ( {
      contactId: item.contactId, number: i + 1, name: item.name,
      line: [role( item.title, item.company ), item.reason].filter( Boolean ).join( ' · ' ),
      snippet: snippet( item.draftPreview ),
      chip: item.kind === 'opened_no_reply' ? 'Follow up' : 'Reach out',
      chipTint: item.kind === 'opened_no_reply' ? 'blue' : 'amber',
    } ) ),
    firstEmails: today.firstEmails.map( ( p, i ) => ( {
      contactId: p.contactId, number: i + 1, name: p.name, line: role( p.title, p.company ) || p.email,
      snippet: '', chip: 'First email', chipTint: 'green',
    } ) ),
    firstEmailsMore: Math.max( 0, today.firstEmailsTotal - today.firstEmails.length ),
    addedToday: today.addedToday.map( ( p, i ) => ( {
      contactId: p.contactId, number: i + 1, name: p.name, line: role( p.title, p.company ) || p.email || 'No email yet',
      snippet: '', chip: p.important ? 'Important' : p.email ? 'Has email' : 'No email',
      chipTint: p.important ? 'gold' : p.email ? 'green' : 'grey',
    } ) ),
  };
}

/**
 * Network's Today (Ty, 2026-12-05): replaces Daily Momentum in Network's
 * menu with only Network's things. Same data as the iPhone app's Today.
 */
@Component( {
  selector: 'app-today',
  standalone: true,
  imports: [CommonModule, RouterLink, SaPreloaderComponent],
  templateUrl: './today.component.html',
  styleUrl: './today.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
} )
export class TodayComponent implements OnInit, OnDestroy {
  private readonly auth = inject( NetworkAuthService );
  private readonly service = inject( NetworkTodayService );
  private readonly cdr = inject( ChangeDetectorRef );
  private readonly platformId = inject( PLATFORM_ID );
  private sub?: Subscription;

  state: 'loading' | 'signed-out' | 'ready' | 'error' = 'loading';
  view: TodayView | null = null;
  errorMessage = '';

  ngOnInit (): void {
    if ( !isPlatformBrowser( this.platformId ) ) return;
    this.sub = this.auth.isLoggedIn().subscribe( ( loggedIn ) => {
      if ( loggedIn ) {
        void this.load();
      } else {
        this.state = 'signed-out';
        this.view = null;
        this.cdr.markForCheck();
      }
    } );
  }

  ngOnDestroy (): void {
    this.sub?.unsubscribe();
  }

  async load (): Promise<void> {
    this.state = 'loading';
    this.cdr.markForCheck();
    try {
      this.view = buildTodayView( await this.service.load() );
      this.state = 'ready';
    } catch {
      this.errorMessage = 'Today didn’t load. Try again in a moment.';
      this.state = 'error';
    }
    this.cdr.markForCheck();
  }

  trackRow ( _index: number, row: TodayRow ): string {
    return row.contactId;
  }
}
