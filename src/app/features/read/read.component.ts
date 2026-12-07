import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { LinkPreviewService } from '../../services/link-preview.service';
import { Contact } from '../../models/contact.model';
import { EmailStages } from '../../shared/email-stage-progress/email-stage-progress.component';
import { FormatCategoryPipe } from '../../pipes/format-category.pipe';
import { TruncatePipe } from '../../pipes/truncate.pipe';
import { PreloaderComponent } from '../../shared/preloader/preloader.component';
import { stageTint } from '../../shared/stage-tint';
import { toExternalHref } from '../../shared/external-href';
import { RouterLink } from '@angular/router';

const DAY_MS = 86400000;
const REACHED_GRACE_MS = 5 * 60 * 1000;

export interface ContactNextStep {
  /** "Next step · No contact yet". */
  reason: string;
  title: string;
  detail: string;
  canEmail: boolean;
}

export interface ContactSummary {
  nextStep: ContactNextStep | null;
  /** Hero chips besides status (design_handoff_network_ios_theme). */
  chips: { label: string; tint: string; }[];
  strip: { label: string; value: string; }[];
}

const parse = ( value: unknown ): number => {
  const ms = Date.parse( String( value || '' ) );
  return Number.isNaN( ms ) ? 0 : ms;
};

/**
 * The Next step card, extra chips and stat strip for a contact, worked out
 * once per contact (same rules as the iPhone app's contact page).
 */
export function buildContactSummary ( contact: Contact | null | undefined, now = Date.now() ): ContactSummary {
  if ( !contact ) return { nextStep: null, chips: [], strip: [] };
  const raw = contact as Contact & { lastContacted?: string; dateAdded?: string; source?: string; };
  const last = parse( raw.lastContacted );
  const added = parse( raw.dateAdded );
  const reached = !!last && ( !added || Math.abs( last - added ) > REACHED_GRACE_MS );
  const days = reached ? Math.max( 0, Math.floor( ( now - last ) / DAY_MS ) ) : 0;
  const hasEmail = !!contact.emailAddresses?.some( ( e ) => e.emailAddress?.trim() );
  const imported = !!contact.importBatchId || /import/i.test( raw.source || '' );

  let nextStep: ContactNextStep;
  if ( !hasEmail ) {
    nextStep = { reason: 'Next step · No email', title: 'Find an email address', detail: 'There is no way to reach this person yet. Add an email, or run Enrich below.', canEmail: false };
  } else if ( !reached ) {
    nextStep = { reason: 'Next step · No contact yet', title: 'Send a first email', detail: `${imported ? 'Imported' : 'Added'} with an email address and no history. A short intro gets this relationship moving.`, canEmail: true };
  } else if ( days >= 30 ) {
    nextStep = { reason: 'Next step · Going quiet', title: 'Send a follow-up', detail: `Last contact was ${days} days ago. A short note keeps this relationship warm.`, canEmail: true };
  } else {
    nextStep = { reason: 'Next step · In touch', title: 'Keep the momentum', detail: days ? `Last contact was ${days} day${days === 1 ? '' : 's'} ago.` : 'You were in touch today.', canEmail: true };
  }

  const chips: { label: string; tint: string; }[] = [];
  if ( !reached ) chips.push( { label: 'No activity yet', tint: 'amber' } );
  if ( contact.important ) chips.push( { label: 'Important', tint: 'gold' } );
  if ( imported ) chips.push( { label: 'Imported', tint: 'grey' } );

  const category = Array.isArray( contact.category ) ? contact.category.join( ', ' ) : ( contact.category || '' );
  const stage = EmailStages.find( ( s ) => s.stage === contact.emailStage );
  const strip = [
    { label: 'Last contact', value: reached ? new Date( last ).toLocaleDateString( undefined, { month: 'short', day: 'numeric' } ) : '—' },
    { label: 'Engagement', value: stage ? stage.emailType : 'No activity' },
    { label: 'Category', value: category ? category.replace( /[-_]/g, ' ' ) : '—' },
    { label: 'Source', value: imported ? 'Import' : ( raw.source || 'Added' ) },
  ];
  return { nextStep, chips, strip };
}

/**
 * Ported from features/contact/read/read.component.ts, trimmed to the
 * core "view a contact" experience. The original (787 lines + ~1,300
 * lines across its shared sub-components) is closer to a kitchen sink:
 * LinkedIn paste/screenshot import with AI field-mapping, auto-archive
 * automation tied to email engagement, sent-email history with a
 * communication-frequency chart, company enrichment triggers, an
 * interactive Google Map. All of that is deliberately deferred, not
 * silently dropped - each piece is a real, substantial feature in its own
 * right (the LinkedIn import alone needs OpenAIService + LinkedInService),
 * not something that belongs bundled into getting contact viewing working.
 *
 * What's kept: identity, status, notes, company details (address as text,
 * no Google Maps dependency), profile type pills, email/phone list,
 * images. No longer extends TopDogComponent - that base class's readiness
 * gating (userId/tenantId/firebaseUser) is handled by whichever page hosts
 * this component (contact-home already does its own auth-context
 * watching), so re-deriving it here would be redundant, not additive.
 */
@Component( {
  selector: 'app-read',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    FormatCategoryPipe,
    TruncatePipe,
    PreloaderComponent,
    RouterLink,
  ],
  templateUrl: './read.component.html',
  styleUrl: './read.component.css',
} )
export class ReadComponent implements OnInit, OnChanges {
  @Input() contact?: Contact | null;
  @Input() showAdditionalInfo: boolean = true;
  @Input() isPublicProfile: boolean = false;
  @Input() userId?: string;
  @Input() isLoading = false;

  previewData: any = null;
  summary: ContactSummary = { nextStep: null, chips: [], strip: [] };
  visibleCompanyAddresses: any[] = [];
  /** Absolute company website link, or '' to show the name as plain text (bare domains get https://). */
  companyHref = '';
  private fetchLinkPreviewSubscription?: Subscription;

  constructor ( private linkPreviewService: LinkPreviewService ) { }

  ngOnInit (): void {
    this.summary = buildContactSummary( this.contact );
    this.companyHref = toExternalHref( this.contact?.company?.url );
    this.refreshVisibleCompanyAddresses();
    this.generateLinkPreview();
  }

  ngOnChanges ( changes: SimpleChanges ): void {
    if ( changes['contact'] ) {
      this.summary = buildContactSummary( this.contact );
      this.companyHref = toExternalHref( this.contact?.company?.url );
      this.refreshVisibleCompanyAddresses();
      this.generateLinkPreview();
    }
  }

  ngOnDestroy (): void {
    this.fetchLinkPreviewSubscription?.unsubscribe();
  }

  private refreshVisibleCompanyAddresses (): void {
    const companyAddresses = Array.isArray( this.contact?.company?.addresses )
      ? this.contact?.company?.addresses
      : [];

    this.visibleCompanyAddresses = ( companyAddresses || [] ).filter( address => this.hasMeaningfulAddress( address ) );
  }

  private hasMeaningfulAddress ( address: any ): boolean {
    if ( !address ) return false;

    const textFields = [
      address.streetAddress,
      address.city,
      address.state,
      address.zip,
      address.county,
      address.country
    ];

    return textFields.some( value => String( value || '' ).trim().length > 0 );
  }

  readonly stages = EmailStages;

  /** 1–8 from contact.emailStage, 0 when unknown. */
  get stageIndex (): number {
    return this.stages.find( ( s ) => s.stage === this.contact?.emailStage )?.number || 0;
  }

  /** The next stage's name, or '' at Won/Lost. */
  get nextStage (): string {
    const i = this.stageIndex;
    if ( !i || i >= 6 ) return i === 6 ? 'Won or Lost' : '';
    return this.stages[i].emailType;
  }

  get fullName (): string {
    return [this.contact?.firstName, this.contact?.middleName, this.contact?.lastName].filter( ( p ) => p?.trim() ).join( ' ' );
  }

  get statusTint (): string {
    return stageTint( this.contact?.status );
  }

  get firstEmail (): string {
    return this.contact?.emailAddresses?.find( ( e ) => e.emailAddress?.trim() )?.emailAddress?.trim() || '';
  }

  get firstPhone (): string {
    return this.contact?.phoneNumbers?.find( ( p ) => p.phoneNumber?.trim() )?.phoneNumber?.trim() || '';
  }

  /** Digits and a leading + only, for tel: and sms: links. */
  dialable ( phone: string | undefined ): string {
    return ( phone || '' ).replace( /[^\d+]/g, '' );
  }

  get contactInitials (): string {
    const first = ( this.contact?.firstName || '' ).trim();
    const last = ( this.contact?.lastName || '' ).trim();
    const initials = `${first.charAt( 0 )}${last.charAt( 0 )}`.toUpperCase();
    if ( initials ) {
      return initials;
    }

    const company = ( this.contact?.company?.name || '' ).trim();
    return company ? company.charAt( 0 ).toUpperCase() : '?';
  }

  get visibleImages () {
    const images = Array.isArray( this.contact?.images ) ? this.contact.images : [];
    return images.filter( img => this.isDisplayableImage( img ) );
  }

  private isDisplayableImage ( img: any ): boolean {
    if ( !img || img._loadError ) return false;

    const src = String( img.src || '' ).trim();
    if ( !src ) return false;

    const normalizedSrc = src.replace( /^\//, '' ).toLowerCase();
    return normalizedSrc !== 'assets/nophoto.svg';
  }

  public onImageError ( img: any ): void {
    if ( img ) {
      img._loadError = true;
    }
  }

  getFormattedDate ( dateValue: any ): string {
    try {
      if ( !dateValue ) return '';

      if (
        typeof dateValue === 'object' &&
        typeof dateValue.toDate === 'function'
      ) {
        return dateValue.toDate().toLocaleString();
      }

      const parsed = new Date( dateValue );
      if ( !isNaN( parsed.getTime() ) ) {
        return parsed.toLocaleString();
      }

      return dateValue;
    } catch ( e ) {
      return '';
    }
  }

  onView ( src: string ): void {
    window.open( src, '_blank' );
  }

  /** Same precedence as read.component.ts's generateLinkPreview: socialMedia's "website" entry wins over company.url. */
  public generateLinkPreview (): void {
    let urlToPreview: string | null = null;

    if ( this.contact?.company?.url ) {
      urlToPreview = this.contact.company.url;
    }

    if ( this.contact?.socialMedia ) {
      const websiteEntry = this.contact.socialMedia.find(
        ( social ) => social.platform === 'website'
      );
      if ( websiteEntry?.url ) {
        urlToPreview = websiteEntry.url;
      }
    }

    if ( urlToPreview ) {
      this.fetchLinkPreviewSubscription = this.linkPreviewService
        .fetchLinkPreview( urlToPreview )
        .subscribe( {
          next: ( data ) => { this.previewData = data; },
          error: () => { /* no preview image is a fine fallback */ },
        } );
    }
  }
}
