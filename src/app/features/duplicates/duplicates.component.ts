import { CommonModule, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { getAuth } from 'firebase/auth';
import { Subscription, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { NetworkAuthService } from '../../services/network-auth.service';
import { SaPreloaderComponent } from '../../shared/sa-preloader/sa-preloader.component';
import { WriteActionDirective } from '../../shared/write-access/write-action.directive';

/** One side of a pair, as todd-backend networkDuplicates.service toSide sends it. */
export interface DuplicateSide {
  id: string;
  name: string;
  company: string;
  title: string;
  status: string;
  emails: string[];
  phones: string[];
  dateAdded: string | null;
  lastContacted: string | null;
}

export interface DuplicatePair { id: string; reason: string; a: DuplicateSide; b: DuplicateSide; }

/** A side with its lines worked out once (no work in the template). */
export interface SideView { id: string; name: string; lines: string[]; }
export interface PairView { id: string; reason: string; a: SideView; b: SideView; ids: [string, string]; }

const day = ( iso: string | null ) => {
  if ( !iso ) return '';
  const d = new Date( iso );
  return isNaN( d.getTime() ) ? '' : d.toLocaleDateString( 'en-US', { month: 'short', day: 'numeric', year: 'numeric' } );
};

export function toSideView ( side: DuplicateSide ): SideView {
  const lines = [
    [side.title, side.company].filter( Boolean ).join( ' · ' ),
    ...side.emails,
    ...side.phones,
    side.status ? `Stage: ${ side.status }` : '',
    side.dateAdded ? `Added ${ day( side.dateAdded ) }` : '',
    side.lastContacted ? `Last contacted ${ day( side.lastContacted ) }` : '',
  ].filter( Boolean );
  return { id: side.id, name: side.name, lines };
}

export function toPairView ( pair: DuplicatePair ): PairView {
  return { id: pair.id, reason: pair.reason, a: toSideView( pair.a ), b: toSideView( pair.b ), ids: [pair.a.id, pair.b.id] };
}

/**
 * Possible duplicates (Ty, 2026-12-05): pairs that look like the same person,
 * side by side. Merge keeps the fuller record and folds the other into it
 * (emails keep their checks; notes, phones, tags and history combine); it asks
 * first because it removes a record. "Not the same person" hides the pair for good.
 */
@Component( {
  selector: 'app-duplicates',
  standalone: true,
  imports: [CommonModule, RouterLink, SaPreloaderComponent, WriteActionDirective],
  templateUrl: './duplicates.component.html',
  styleUrl: './duplicates.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
} )
export class DuplicatesComponent implements OnInit, OnDestroy {
  private readonly http = inject( HttpClient );
  private readonly auth = inject( NetworkAuthService );
  private readonly cdr = inject( ChangeDetectorRef );
  private readonly platformId = inject( PLATFORM_ID );
  private readonly base = `${ environment.backendURL }/network/duplicates`;
  private sub?: Subscription;

  state: 'loading' | 'signed-out' | 'ready' | 'error' = 'loading';
  pairs: PairView[] = [];
  /** The pair whose Merge is waiting for "Yes, merge". */
  confirmFor = '';
  busyFor = '';
  notice = '';
  errorFor = '';
  errorText = '';

  readonly trackPair = ( _i: number, pair: PairView ): string => pair.id;

  ngOnInit (): void {
    if ( !isPlatformBrowser( this.platformId ) ) return;
    this.sub = this.auth.isLoggedIn().subscribe( ( loggedIn ) => {
      if ( loggedIn ) {
        void this.load();
      } else {
        this.state = 'signed-out';
        this.cdr.markForCheck();
      }
    } );
  }

  ngOnDestroy (): void {
    this.sub?.unsubscribe();
  }

  private async headers (): Promise<Record<string, string>> {
    const user = getAuth().currentUser;
    if ( !user ) throw new Error( 'Please sign in again.' );
    return { Authorization: `Bearer ${ await user.getIdToken() }` };
  }

  async load (): Promise<void> {
    this.state = 'loading';
    this.cdr.markForCheck();
    try {
      const res = await firstValueFrom( this.http.get<{ data: { pairs: DuplicatePair[] } }>( this.base, { headers: await this.headers() } ) );
      this.pairs = ( res?.data?.pairs || [] ).map( toPairView );
      this.state = 'ready';
    } catch {
      this.state = 'error';
    }
    this.cdr.markForCheck();
  }

  askMerge ( pair: PairView ): void {
    this.confirmFor = this.confirmFor === pair.id ? '' : pair.id;
    this.errorFor = '';
  }

  async merge ( pair: PairView ): Promise<void> {
    await this.act( pair, 'merge', `Merged. ${ pair.a.name } is one contact now.` );
  }

  async dismiss ( pair: PairView ): Promise<void> {
    await this.act( pair, 'dismiss', 'Got it. We won’t suggest that pair again.' );
  }

  private async act ( pair: PairView, action: 'merge' | 'dismiss', done: string ): Promise<void> {
    if ( this.busyFor ) return;
    this.busyFor = pair.id;
    this.errorFor = '';
    this.cdr.markForCheck();
    try {
      await firstValueFrom( this.http.post( `${ this.base }/${ action }`, { ids: pair.ids }, { headers: await this.headers() } ) );
      // A merged record may appear in other pairs; drop those too.
      this.pairs = this.pairs.filter( ( p ) => p.id !== pair.id && ( action === 'dismiss' || !p.ids.some( ( id ) => pair.ids.includes( id ) ) ) );
      this.notice = done;
      this.confirmFor = '';
    } catch ( error: any ) {
      this.errorFor = pair.id;
      this.errorText = String( error?.error?.error || error?.error?.message || ( action === 'merge' ? 'Couldn’t merge these contacts.' : 'Couldn’t save that.' ) );
    } finally {
      this.busyFor = '';
      this.cdr.markForCheck();
    }
  }
}
