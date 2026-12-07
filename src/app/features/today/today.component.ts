import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { NetworkAuthService } from '../../services/network-auth.service';
import { NetworkToday, NetworkTodayService, TODAY_LOAD_TIMEOUT_MS, TodaySuggestion } from '../../services/network-today.service';

import { SaPreloaderComponent } from '../../shared/sa-preloader/sa-preloader.component';
export interface TodayTile { label: string; value: number; detail: string; tint: string; }
export interface TodayRow { contactId: string; number: number; name: string; line: string; snippet: string; chip: string; chipTint: string; }
export interface SuggestionRow {
  placeId: string;
  name: string;
  /** "Bakery · Tacoma, WA · bread.com" */
  line: string;
  why: string;
  website: string;
  /** set once saved */
  contactId: string | null;
  busy: boolean;
  error: string;
}
export interface TodayView {
  dateLine: string;
  tiles: TodayTile[];
  reachOut: TodayRow[];
  firstEmails: TodayRow[];
  firstEmailsMore: number;
  addedToday: TodayRow[];
  /** off: the section is hidden (no Network plan or nothing to show). */
  suggestions: 'off' | 'hint' | 'list';
  suggestionHint: string;
  suggestionHintUrl: string;
  suggested: SuggestionRow[];
}

export function toSuggestionRow ( s: TodaySuggestion ): SuggestionRow {
  const place = [s.city, s.state].filter( Boolean ).join( ', ' );
  return {
    placeId: s.placeId, name: s.name, why: s.why, website: s.website,
    line: [s.category, place, s.domain].filter( Boolean ).join( ' · ' ),
    contactId: s.savedContactId || null, busy: false, error: '',
  };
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
  const sug = today.suggestions;
  const suggested = sug && sug.status === 'ready' ? sug.items.map( toSuggestionRow ) : [];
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
    suggestions: suggested.length ? 'list' : sug && sug.status === 'no_profile' ? 'hint' : 'off',
    suggestionHint: sug?.hint || '',
    suggestionHintUrl: sug?.hintUrl || 'https://app.16ahead.com/update-profile',
    suggested,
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
  private authWait?: ReturnType<typeof setTimeout>;

  state: 'loading' | 'signed-out' | 'ready' | 'error' = 'loading';
  view: TodayView | null = null;
  errorMessage = '';

  ngOnInit (): void {
    if ( !isPlatformBrowser( this.platformId ) ) return;
    // If sign-in never reports back, say so instead of loading forever.
    this.authWait = setTimeout( () => {
      if ( this.state !== 'loading' ) return;
      this.errorMessage = 'Today didn’t load. Try again in a moment.';
      this.state = 'error';
      this.cdr.markForCheck();
    }, TODAY_LOAD_TIMEOUT_MS );
    this.sub = this.auth.isLoggedIn().subscribe( ( loggedIn ) => {
      clearTimeout( this.authWait );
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
    clearTimeout( this.authWait );
    this.sub?.unsubscribe();
  }

  async load (): Promise<void> {
    this.state = 'loading';
    this.cdr.markForCheck();
    try {
      this.view = buildTodayView( await this.service.load() );
      this.state = 'ready';
    } catch ( error ) {
      this.errorMessage = ( error as { name?: string; } )?.name === 'TimeoutError'
        ? 'Today is taking too long to load. Try again in a moment.'
        : 'Today didn’t load. Try again in a moment.';
      this.state = 'error';
    }
    this.cdr.markForCheck();
  }

  /** "Save to Network". */
  async save ( row: SuggestionRow ): Promise<void> {
    if ( row.busy || row.contactId ) return;
    this.patch( row.placeId, { busy: true, error: '' } );
    try {
      const contactId = await this.service.saveSuggestion( row.placeId );
      this.patch( row.placeId, { busy: false, contactId } );
    } catch {
      this.patch( row.placeId, { busy: false, error: 'Couldn’t save that. Try again.' } );
    }
  }

  /** "Skip": gone for good. */
  async skip ( row: SuggestionRow ): Promise<void> {
    if ( row.busy || !this.view ) return;
    this.patch( row.placeId, { busy: true, error: '' } );
    try {
      await this.service.skipSuggestion( row.placeId );
      if ( this.view ) this.view = { ...this.view, suggested: this.view.suggested.filter( ( r ) => r.placeId !== row.placeId ) };
      this.cdr.markForCheck();
    } catch {
      this.patch( row.placeId, { busy: false, error: 'Couldn’t skip that. Try again.' } );
    }
  }

  private patch ( placeId: string, change: Partial<SuggestionRow> ): void {
    if ( !this.view ) return;
    this.view = { ...this.view, suggested: this.view.suggested.map( ( r ) => r.placeId === placeId ? { ...r, ...change } : r ) };
    this.cdr.markForCheck();
  }

  trackSuggestion ( _index: number, row: SuggestionRow ): string {
    return row.placeId;
  }

  trackRow ( _index: number, row: TodayRow ): string {
    return row.contactId;
  }
}
