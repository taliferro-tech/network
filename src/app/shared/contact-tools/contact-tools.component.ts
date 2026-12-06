import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, OnChanges, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Contact } from '../../models/contact.model';
import { NetworkDataService } from '../../services/network-data.service';
import { CONTACT_ANGLES } from '../contact-angle/contact-angle';
import { WriteActionDirective } from '../write-access/write-action.directive';

import { EmailCheck, emailChecks } from './email-check';

export { emailChecks } from './email-check';

/**
 * Under a contact (Ty, 2026-12-01): why they're here (Angle, which drafts follow), the Enrich and Fix the data
 * actions the old TODD contact page had (they run on the server: POST /network/contacts/:id/enrich | fix-data),
 * and each address's email check from the nightly run. No on-demand email checks: those are paid, so they run
 * only overnight. The contact reloads by itself (the page listens to it live).
 */
@Component( {
  selector: 'app-contact-tools',
  standalone: true,
  imports: [CommonModule, FormsModule, WriteActionDirective],
  templateUrl: './contact-tools.component.html',
  styleUrl: './contact-tools.component.css',
} )
export class ContactToolsComponent implements OnChanges {
  @Input() contact: Contact | null = null;
  @Input() tenantId = '';

  private readonly http = inject( HttpClient );
  private readonly data = inject( NetworkDataService );

  readonly angles = CONTACT_ANGLES;
  angle = '';
  note = '';
  noteSaved = '';
  emailChecks: EmailCheck[] = [];
  busy: '' | 'enrich' | 'fix' | 'angle' = '';
  message = '';
  messageIsError = false;
  enrichedLabel = '';
  fixedLabel = '';
  /** Deal value as typed, the last saved value ('' = none), and whether they differ. */
  dealText = '';
  dealSaved = '';
  dealChanged = false;
  dealMessage = '';
  dealIsError = false;

  ngOnChanges (): void {
    const c = this.contact;
    if ( !c ) return;
    if ( this.busy !== 'angle' ) {
      this.angle = c.angle || '';
      if ( this.noteSaved === ( this.note || '' ) || !this.note ) { this.note = c.angleNote || ''; this.noteSaved = this.note; }
    }
    if ( !this.dealChanged ) {
      this.dealSaved = dealToText( ( c as any ).dealValue );
      this.dealText = this.dealSaved ? `$${ Number( this.dealSaved ).toLocaleString( 'en-US' ) }` : '';
    }
    this.emailChecks = emailChecks( c );
    this.enrichedLabel = when( ( c as any ).lastEnriched, 'Enriched' );
    this.fixedLabel = when( ( c as any ).lastReconfigured, 'Fixed' );
  }

  get noteChanged (): boolean { return ( this.note || '' ).trim() !== ( this.noteSaved || '' ).trim(); }

  async setAngle ( key: string ): Promise<void> {
    if ( !this.contact || this.busy ) return;
    const next = this.angle === key ? '' : key;
    const previous = this.angle;
    this.angle = next;
    await this.save( { angle: next } as Partial<Contact>, () => { this.angle = previous; } );
  }

  async saveNote (): Promise<void> {
    if ( !this.contact || this.busy || !this.noteChanged ) return;
    const note = ( this.note || '' ).trim().slice( 0, 300 );
    await this.save( { angleNote: note } as Partial<Contact>, () => null, () => { this.noteSaved = note; } );
  }

  private async save ( patch: Partial<Contact>, undo: () => void, done?: () => void ): Promise<void> {
    this.busy = 'angle';
    this.message = '';
    try {
      await this.data.updateContact( this.tenantId, this.contact!.id, patch );
      done?.();
      this.flash( 'Saved. Drafts to this person follow it.' );
    } catch {
      undo();
      this.flash( "Couldn't save that. Try again.", true );
    } finally {
      this.busy = '';
    }
  }

  onDealInput ( text: string ): void {
    this.dealChanged = dealToText( text ) !== this.dealSaved || ( !!( text || '' ).trim() && !dealToText( text ) );
    this.dealMessage = '';
  }

  async saveDeal (): Promise<void> {
    if ( !this.contact || this.busy || !this.dealChanged ) return;
    const raw = ( this.dealText || '' ).trim();
    const normalized = dealToText( raw );
    if ( raw && !normalized ) {
      this.dealMessage = 'Type an amount, like 5000.';
      this.dealIsError = true;
      return;
    }
    this.busy = 'angle';
    try {
      await this.data.updateContact( this.tenantId, this.contact.id, { dealValue: normalized ? Number( normalized ) : null } );
      this.dealSaved = normalized;
      this.dealChanged = false;
      this.dealText = normalized ? `$${ Number( normalized ).toLocaleString( 'en-US' ) }` : '';
      this.dealMessage = normalized ? 'Saved. Pipeline counts it.' : 'Deal value cleared.';
      this.dealIsError = false;
    } catch {
      this.dealMessage = "Couldn't save that. Try again.";
      this.dealIsError = true;
    } finally {
      this.busy = '';
    }
  }

  async run ( action: 'enrich' | 'fix' ): Promise<void> {
    if ( !this.contact || this.busy ) return;
    this.busy = action;
    this.message = action === 'enrich' ? 'Looking the company up…' : 'Putting each piece of information in the right field…';
    this.messageIsError = false;
    try {
      const path = action === 'enrich' ? 'enrich' : 'fix-data';
      const res = await firstValueFrom( this.http.post<{ data: any }>( `${ environment.backendURL }/network/contacts/${ encodeURIComponent( this.contact.id ) }/${ path }`, {} ) );
      if ( action === 'fix' ) {
        const changed: string[] = res?.data?.changed || [];
        this.flash( changed.length ? `Fixed: ${ changed.map( fieldName ).join( ', ' ) }.` : 'Everything was already in the right place.' );
      } else {
        this.flash( 'Company details filled in.' );
      }
    } catch ( error: any ) {
      this.flash( String( error?.error?.error || ( action === 'enrich' ? "Couldn't enrich this contact." : "Couldn't fix this contact." ) ), true );
    } finally {
      this.busy = '';
    }
  }

  private flash ( text: string, isError = false ): void {
    this.message = text;
    this.messageIsError = isError;
  }
}

/** Any typed or stored amount as plain digits ("12500" or "99.5"); '' when empty or not a number. */
export function dealToText ( value: unknown ): string {
  if ( value === null || value === undefined ) return '';
  const cleaned = String( value ).replace( /[$,\s]/g, '' );
  if ( !cleaned ) return '';
  const n = Number( cleaned );
  return Number.isFinite( n ) && n >= 0 ? String( Math.round( n * 100 ) / 100 ) : '';
}

function when ( iso: string | undefined, word: string ): string {
  if ( !iso ) return '';
  const d = new Date( iso );
  return isNaN( d.getTime() ) ? '' : `${ word } ${ d.toLocaleDateString( 'en-US', { month: 'short', day: 'numeric' } ) }`;
}

function fieldName ( key: string ): string {
  return ( { firstName: 'first name', middleName: 'middle name', lastName: 'last name', jobTitle: 'job title', phoneNumbers: 'phone numbers', addresses: 'addresses', company: 'company', email: 'email', profession: 'profession', title: 'title' } as Record<string, string> )[key] || key;
}
