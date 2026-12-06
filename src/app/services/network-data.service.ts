import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  getFirestore,
} from 'firebase/firestore';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

import { Contact } from '../models/contact.model';
import { isSystemCheckContact } from '../shared/system-check-contact';

/**
 * Trimmed, Firestore-direct data layer for the standalone Network app -
 * same collection path convention as TODD's DataService.getCollectionReference
 * (`tenants/{tenantId}/contacts`, confirmed against `data.service.ts` and
 * matching what `networkRoutes.js` already uses server-side for the iOS
 * app), but reimplemented from scratch rather than porting the 2000+ line
 * original. Each method here exists because a specific ported component
 * needs it - this is not meant to be a complete recreation of DataService's
 * full surface, only the slice Network's own pages use.
 */
@Injectable( { providedIn: 'root' } )
export class NetworkDataService {
  private readonly http = inject( HttpClient );

  private get firestore () {
    return getFirestore();
  }

  private contactsRef ( tenantId: string ) {
    return collection( this.firestore, `tenants/${tenantId}/contacts` );
  }

  /** Mirrors DataService.getCollectionDataWithLimit('CONTACTS', ...). */
  async getRecentContacts ( tenantId: string, limitTo = 5 ): Promise<Contact[]> {
    const q = query( this.contactsRef( tenantId ), orderBy( 'lastUpdated', 'desc' ), limit( limitTo ) );
    const snap = await getDocs( q );
    return snap.docs.map( ( d ) => ( { ...( d.data() as any ), id: d.id } ) as Contact ).filter( ( c ) => !isSystemCheckContact( c ) );
  }

  /**
   * Mirrors DataService.addDocument('CONTACTS', ...): add, then patch the
   * new doc with its own id (TODD stores id redundantly inside the document
   * itself, not just as the Firestore doc id - several components read
   * `contact.id` directly off the data, not off the doc reference).
   */
  async addContact ( tenantId: string, data: Partial<Contact> ): Promise<string> {
    const ref = this.contactsRef( tenantId );
    const docRef = await addDoc( ref, data );
    await updateDoc( doc( ref, docRef.id ), { id: docRef.id } );
    return docRef.id;
  }

  /**
   * Bulk counterpart to addContact, for csv-import. Unlike TODD's original
   * DataService.uploadData, this doesn't dedupe/merge against existing
   * contacts by matching fields - every row becomes a new document. Writes
   * are chunked to stay under Firestore's 500-operation batch limit.
   */
  async uploadContacts ( tenantId: string, contacts: Partial<Contact>[], existingByEmail: Map<string, string> = new Map() ): Promise<{ successCount: number; failureCount: number; skippedCount: number; updatedCount: number }> {
    const ref = this.contactsRef( tenantId );
    const chunkSize = 450;
    let successCount = 0;
    let failureCount = 0;
    let updatedCount = 0;
    // Emails seen in this file too, so the same person twice in one CSV becomes one contact.
    const known = new Map( existingByEmail );

    for ( let i = 0; i < contacts.length; i += chunkSize ) {
      const chunk = contacts.slice( i, i + chunkSize );
      const batch = writeBatch( this.firestore );
      let added = 0;
      let updated = 0;

      chunk.forEach( ( contact ) => {
        const emails = contactEmails( contact );
        const match = emails.map( ( email ) => known.get( email ) ).find( Boolean );
        if ( match ) {
          // Already in Network: fill in what the row adds, never replace their emails
          // (each one carries its saved nightly check).
          batch.set( doc( ref, match ), importUpdate( contact ), { merge: true } );
          updated += 1;
          return;
        }
        const docRef = doc( ref );
        batch.set( docRef, { ...contact, id: docRef.id } );
        emails.forEach( ( email ) => { if ( !known.has( email ) ) known.set( email, docRef.id ); } );
        added += 1;
      } );

      try {
        await batch.commit();
        successCount += added;
        updatedCount += updated;
      } catch {
        failureCount += chunk.length;
      }
    }

    return { successCount, failureCount, skippedCount: 0, updatedCount };
  }

  /** CSV import: the contact id behind each email already in Network (lowercased). */
  async emailIndex (): Promise<Map<string, string>> {
    const rows = await this.getContactRows();
    const map = new Map<string, string>();
    rows.forEach( ( row ) => contactEmails( row ).forEach( ( email ) => { if ( !map.has( email ) ) map.set( email, row.id ); } ) );
    return map;
  }

  /** Mirrors DataService.getContactFullByIdOnce(contactId, user). */
  async getContact ( tenantId: string, contactId: string ): Promise<Contact | null> {
    if ( !contactId ) return null;
    const snap = await getDoc( doc( this.contactsRef( tenantId ), contactId ) );
    return snap.exists() ? ( { id: snap.id, ...( snap.data() as any ) } as Contact ) : null;
  }

  /** Mirrors DataService.getDocument('CONTACTS', ...) / getDocumentRealtime - live updates, not a one-time fetch. */
  getContactRealtime ( tenantId: string, contactId: string ): Observable<Contact | null> {
    return new Observable( ( subscriber ) => {
      const unsubscribe = onSnapshot(
        doc( this.contactsRef( tenantId ), contactId ),
        ( snap ) => subscriber.next( snap.exists() ? ( { id: snap.id, ...( snap.data() as any ) } as Contact ) : null ),
        ( error ) => subscriber.error( error ),
      );
      return unsubscribe;
    } );
  }

  /** Mirrors DataService.setDocument('CONTACTS', ...): merge, not overwrite. */
  async updateContact ( tenantId: string, contactId: string, data: Partial<Contact> ): Promise<void> {
    await setDoc( doc( this.contactsRef( tenantId ), contactId ), data, { merge: true } );
  }

  /** Deletes one contact through deleteContacts, so it is archived too. */
  async deleteContact ( tenantId: string, contact: Contact ): Promise<void> {
    const { failed } = await this.deleteContacts( tenantId, [contact] );
    if ( failed.length ) throw new Error( 'Unable to delete that contact.' );
  }

  /**
   * Deletes contacts the way TODD does: each one is copied into
   * tenants/{tenantId}/deleted-contacts under the same id and removed from
   * contacts in the same batch, so a contact is never gone without its
   * archive. The archive is what Lead Vault indexes (todd-backend
   * triggers/leadVaultIndexSync.js) and what TODD's CSV import checks so a
   * deleted person doesn't come back on the next import. Before this,
   * Network deleted the doc outright and neither happened.
   *
   * Two writes per contact, so 200 per batch stays under Firestore's 500.
   * A failed batch leaves its contacts untouched and reports them.
   */
  async deleteContacts ( tenantId: string, contacts: Contact[], reason = 'Deleted in Network' ): Promise<{ deleted: string[]; failed: string[] }> {
    const live = this.contactsRef( tenantId );
    const archive = collection( this.firestore, `tenants/${tenantId}/deleted-contacts` );
    const deletedAt = new Date().toISOString();
    const withIds = contacts.filter( ( contact ) => !!contact?.id );
    const deleted: string[] = [];
    const failed: string[] = [];

    for ( let i = 0; i < withIds.length; i += 200 ) {
      const chunk = withIds.slice( i, i + 200 );
      const batch = writeBatch( this.firestore );

      try {
        // Archive the whole stored contact: callers may hold only a list row
        // (getContactRows), and Lead Vault and re-import checks read the archive.
        const stored = await Promise.all( chunk.map( ( contact ) => getDoc( doc( live, contact.id ) ) ) );
        chunk.forEach( ( contact, index ) => {
          const full = stored[index].exists() ? ( stored[index].data() as Contact ) : contact;
          batch.set( doc( archive, contact.id ), stripUndefined( {
            ...full,
            id: contact.id,
            statusBeforeDelete: full.status ?? null,
            status: 'Deleted',
            deletedAt,
            deletedFrom: 'network',
            deletedReason: reason,
          } ) );
          batch.delete( doc( live, contact.id ) );
        } );
        await batch.commit();
        deleted.push( ...chunk.map( ( contact ) => contact.id ) );
      } catch {
        failed.push( ...chunk.map( ( contact ) => contact.id ) );
      }
    }

    return { deleted, failed };
  }

  /**
   * Every contact in the signed-in user's workspace as a slim list row - id,
   * name, company name, profession, stage, email/phone and the email-check
   * flags (todd-backend GET /network/contact-rows). Contacts, Pipeline and
   * Progress use this instead of reading the collection from Firestore: the
   * web SDK can't read only some fields, a full contact averages ~25 KB,
   * and a 6,000-contact workspace (~150 MB) froze those pages. A row is not
   * a full contact - open the contact (getContact) to edit or archive it.
   */
  async getContactRows (): Promise<Contact[]> {
    const response = await firstValueFrom( this.http.get<{ data?: { contacts?: Contact[] } }>(
      `${environment.backendURL}/network/contact-rows` ) );
    return ( response?.data?.contacts || [] ).filter( ( c ) => !isSystemCheckContact( c ) );
  }

  /**
   * Name lookup for the assistant box (find-contact-by-name intents). Uses
   * equality queries on firstName/lastName rather than fetching the whole
   * collection - the old full fetch + substring filter read every contact
   * (thousands, for real tenants) on each question. Firestore can't do
   * substring or case-insensitive matching, so each name part is tried as
   * typed and capitalized; equality on two fields needs no composite index.
   *
   *   "Roland Martin"        -> first=Roland & last=Martin
   *   "Mary Ann Smith"       -> first=Mary & last=Smith, first="Mary Ann" & last=Smith,
   *                             first=Mary & last="Ann Smith"
   *   "Martin"               -> last=Martin, or first=Martin
   */
  async findContactsByName ( tenantId: string, name: string ): Promise<Contact[]> {
    const parts = ( name || '' ).trim().split( /\s+/ ).filter( Boolean );
    if ( !parts.length ) return [];

    const variants = ( v: string ) => {
      const capitalized = v.charAt( 0 ).toUpperCase() + v.slice( 1 ).toLowerCase();
      return Array.from( new Set( [v, capitalized] ) );
    };

    const pairs: Array<{ firstName?: string; lastName?: string; }> = [];
    if ( parts.length === 1 ) {
      variants( parts[0] ).forEach( ( v ) => pairs.push( { lastName: v }, { firstName: v } ) );
    } else {
      for ( let split = 1; split < parts.length; split++ ) {
        const first = parts.slice( 0, split ).join( ' ' );
        const last = parts.slice( split ).join( ' ' );
        for ( const f of variants( first ) ) {
          for ( const l of variants( last ) ) pairs.push( { firstName: f, lastName: l } );
        }
      }
      // A middle name in the question ("Mary Ann Smith") when the record only has first + last.
      if ( parts.length === 3 ) {
        variants( parts[0] ).forEach( ( f ) => variants( parts[2] ).forEach( ( l ) => pairs.push( { firstName: f, lastName: l } ) ) );
      }
    }

    const snaps = await Promise.all( pairs.map( ( pair ) => {
      const filters = Object.entries( pair ).map( ( [field, value] ) => where( field, '==', value ) );
      return getDocs( query( this.contactsRef( tenantId ), ...filters, limit( 10 ) ) );
    } ) );

    const byId = new Map<string, Contact>();
    snaps.forEach( ( snap ) => snap.docs.forEach( ( d ) => {
      if ( !byId.has( d.id ) ) byId.set( d.id, { ...( d.data() as any ), id: d.id } as Contact );
    } ) );
    return Array.from( byId.values() ).filter( ( c ) => !isSystemCheckContact( c ) );
  }
}

/** Firestore rejects undefined values; drop them from plain objects and arrays
 * (Timestamps and other class instances pass through untouched). */
function stripUndefined<T> ( value: T ): T {
  if ( Array.isArray( value ) ) return value.map( stripUndefined ) as unknown as T;
  if ( value && typeof value === 'object' && Object.getPrototypeOf( value ) === Object.prototype ) {
    return Object.fromEntries(
      Object.entries( value ).filter( ( [, v] ) => v !== undefined ).map( ( [k, v] ) => [k, stripUndefined( v )] ),
    ) as T;
  }
  return value;
}

/** A contact's email addresses, lowercased. */
export function contactEmails ( contact: Partial<Contact> ): string[] {
  const list = Array.isArray( ( contact as any )?.emailAddresses ) ? ( contact as any ).emailAddresses : [];
  const flat = typeof ( contact as any )?.email === 'string' ? [{ emailAddress: ( contact as any ).email }] : [];
  return [...list, ...flat]
    .map( ( entry: any ) => String( entry?.emailAddress || '' ).trim().toLowerCase() )
    .filter( ( email: string ) => email.includes( '@' ) );
}

/** What an import row may change on a contact that's already there: non-empty fields, never emails or the id. */
export function importUpdate ( contact: Partial<Contact> ): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  Object.entries( contact || {} ).forEach( ( [key, value] ) => {
    if ( ['id', 'emailAddresses', 'email', 'dateAdded', 'createdAt'].includes( key ) ) return;
    if ( value === undefined || value === null || value === '' ) return;
    if ( Array.isArray( value ) && !value.length ) return;
    out[key] = value;
  } );
  out['lastUpdated'] = new Date().toISOString();
  return out;
}
