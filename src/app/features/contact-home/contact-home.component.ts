import { AfterViewInit, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';
import { environment } from '../../../environments/environment';
import { NetworkAuthService } from '../../services/network-auth.service';
import { NetworkContactStateService } from '../../services/network-contact-state.service';
import { NetworkPageActionsService } from '../../services/network-page-actions.service';
import { NetworkAssistantSignalService } from '../../services/network-assistant-signal.service';
import { BackToTopComponent } from '../../shared/back-to-top/back-to-top.component';
import { WriteActionDirective } from '../../shared/write-access/write-action.directive';
import type { ArcGaugeTone } from '../../shared/arc-gauge/arc-gauge.component';
import type { StatusLedTone } from '../../shared/status-led/status-led.component';
import { PageAction } from '../../models/page-actions.models';
import type { CockpitCommandDeckLink } from '../../shared/cockpit-command-deck/cockpit-command-deck.component';
import { ReliefStatus, SeverityLevel } from '../../models/business-symptom.model';
import { IMPORT_SOURCES, ImportSource, openImportSource } from '../../models/import-sources';
import { NetworkOnboarding, NetworkOnboardingService, OnboardingStep } from '../../services/network-onboarding.service';
import { GoingQuiet, GoingQuietItem, NetworkGoingQuietService } from '../../services/network-going-quiet.service';
import { OutreachLinkService } from '../../services/outreach-link.service';
import { idTokenHeader } from '../../services/id-token-header';

interface NetworkLimitState {
  currentCount: number;
  baseLimit: number;
  extraPacks: number;
  effectiveLimit: number;
  remaining: number;
}

interface NetworkAuthContext {
  tenantId: string;
  userId: string;
  userEmail: string;
}

interface NetworkDashboardCounts {
  totalContacts: number;
  validEmailContacts: number;
  enrichedContacts: number;
  reconfiguredContacts: number;
  contactsNeedingFollowUp: number;
  subscriberContacts: number;
  importantContacts: number;
}

interface NetworkHealthMeter {
  id: string;
  label: string;
  value: number;
  max: number;
  tone: ArcGaugeTone;
  detail: string;
  /** Tile tint (design_handoff_network_ios_theme): red, amber, green, blue. */
  tint?: string;
}

const METER_TINTS: Record<string, string> = {
  'relationship-health': 'red', 'data-readiness': 'amber', 'reachability': 'green', 'relief-progress': 'blue',
};

interface NetworkDiagnosisRow {
  id: string;
  title: string;
  severity: SeverityLevel;
  reliefStatus: ReliefStatus;
  symptom: string;
  evidence: string;
  treatment: string;
  relief: string;
  proofLabel: string;
  proofValue: number;
  proofMax: number;
  proofDetail: string;
  statusTone: StatusLedTone;
  severityLabel: string;
  reliefLabel: string;
}

/**
 * Ported from features/contact/contact-home/contact-home.component.ts -
 * this is the real /network/app home page (confirmed against TODD's own
 * app.routes.ts), replacing the quick-actions placeholder that route was
 * using until now.
 *
 * Data fetching (loadNetworkLimits/fetchDashboardCounts) is unchanged -
 * both hit todd-backend directly via fetch() with header-based auth, no
 * Firestore SDK involved, so nothing needed rewriting there. What's
 * dropped: ToddAssistantBusService and PageActionsService calls, both
 * swapped for no-op stubs (see those files for why) since this app
 * doesn't carry TODD's assistant bus or shared nav-shell chrome.
 */
@Component( {
  selector: 'app-contact-home',
  standalone: true,
  imports: [CommonModule, RouterModule, BackToTopComponent, WriteActionDirective],
  templateUrl: './contact-home.component.html',
  styleUrl: './contact-home.component.css'
} )
export class ContactHomeComponent implements OnInit, AfterViewInit, OnDestroy {
  private static readonly UNLIMITED_CAPACITY_THRESHOLD = 100_000_000;

  private readonly emptyDashboardCounts: NetworkDashboardCounts = {
    totalContacts: 0,
    validEmailContacts: 0,
    enrichedContacts: 0,
    reconfiguredContacts: 0,
    contactsNeedingFollowUp: 0,
    subscriberContacts: 0,
    importantContacts: 0
  };

  isLoggedIn: boolean = false;
  isEmbedded = false;

  limits: NetworkLimitState | null = null;
  isLoadingLimits = false;
  limitsError = '';
  usagePercent = 0;
  /** The backend reports a very large effectiveLimit for unlimited plans
   * (e.g. internal tenants) - show "Unlimited" instead of that number. */
  isUnlimitedCapacity = false;
  usageWarning = '';
  usageWarningLevel: 'safe' | 'warning' | 'danger' | 'full' = 'safe';
  isAtContactLimit = false;

  dashboardCounts: NetworkDashboardCounts | null = null;
  isLoadingDashboardCounts = false;
  dashboardCountsError = '';

  momentumScore = 0;
  healthMeters: NetworkHealthMeter[] = [];
  diagnosisRows: NetworkDiagnosisRow[] = [];
  readonly onboarding = inject( NetworkOnboardingService );
  readonly sources = IMPORT_SOURCES;
  private readonly goingQuiet = inject( NetworkGoingQuietService );
  private readonly outreach = inject( OutreachLinkService );
  /** Going quiet and who's ready for Outreach; null until loaded or signed out. */
  quiet: GoingQuiet | null = null;
  private neverOpenedDismissed = false;

  appStatusSummary = '16Ahead is standing by. Connect the relationship graph to turn diagnosis, treatment, and relief monitoring on.';

  private readonly contactLimitAssistantMessage = 'You can’t generate more revenue because you’ve hit your contact limit.';
  private hasPushedLimitAssistantNudge = false;
  private authContextSubscription: Subscription | null = null;
  private loggedInSubscription: Subscription | null = null;
  private lastAuthContextKey = '';
  private readonly baseRelationshipsCommandDeckLinks: CockpitCommandDeckLink[] = [
    { label: 'Home', icon: 'house', routerLink: '/' },
    { label: 'Contact List', icon: 'address-book', routerLink: '/contact-list' },
    { label: 'Import', icon: 'file-import', routerLink: '/contact-import' },
    { label: 'Pipeline', icon: 'diagram-project', routerLink: '/contact-deal-flow-dashboard' },
    { label: 'Add', icon: 'user-plus', action: () => this.openAddContact() }
  ];

  get relationshipsCommandDeckLinks (): CockpitCommandDeckLink[] {
    return this.isLoggedIn
      ? [...this.baseRelationshipsCommandDeckLinks, { label: 'Log out', icon: 'right-from-bracket', action: () => void this.logOut() }]
      : this.baseRelationshipsCommandDeckLinks;
  }

  constructor (
    private authService: NetworkAuthService,
    private assistantBus: NetworkAssistantSignalService,
    private route: ActivatedRoute,
    private router: Router,
    private contactState: NetworkContactStateService,
    private pageActionsService: NetworkPageActionsService
  ) { }

  ngOnInit (): void {
    this.isEmbedded = this.route.snapshot.queryParamMap.get( 'embedded' ) === 'true';
    this.recomputeDashboardDerivedState();
    this.setLoggedIn();
    this.watchAuthContext();
    this.publishPageContext();
    this.publishPageActions();
    this.assistantBus.emitAssistantActivity( {
      feature: 'contacts',
      page: 'contact-home',
      route: '/app',
      mode: 'dashboard',
      action: 'contact_home_opened',
      summary: {
        hasNetworkFeaturesPage: false,
      }
    } );
  }

  /** Signed in, not embedded, and the checklist has loaded. */
  get setup (): NetworkOnboarding | null {
    return this.isLoggedIn && !this.isEmbedded ? this.onboarding.onboarding() : null;
  }

  get showSetup (): boolean {
    return !!this.setup && !this.setup.allDone;
  }

  /** No contacts yet: Home is only the setup steps and the import panel. */
  get isFirstRun (): boolean {
    return !!this.setup && this.setup.counts.imported === 0;
  }

  get setupTitle (): string {
    const setup = this.setup;
    if ( !setup || setup.counts.imported === 0 ) {
      return setup?.firstName ? `Welcome, ${setup.firstName}. Let’s get your contacts in.` : 'Welcome. Let’s get your contacts in.';
    }
    return this.stepDone( 'cleanup' ) ? 'Your list is clean. Time to reach out.' : '16Ahead is working on your contacts.';
  }

  get setupSub (): string {
    return this.isFirstRun
      ? 'Network is most useful once it has your people in it. Bring them in from wherever they are now, and 16Ahead does the tidying.'
      : 'Your relationship dashboard fills in as contacts are checked. Pick up where you left off below.';
  }

  /** Home shows the four steps a new user acts on or waits for (not "Look at what TODD flagged"). */
  get setupCards (): OnboardingStep[] {
    return ( this.setup?.steps || [] ).filter( ( step ) => step.id !== 'review' );
  }

  stepNumber ( step: OnboardingStep ): number {
    return ( this.setup?.steps || [] ).indexOf( step ) + 1;
  }

  isCurrentStep ( step: OnboardingStep ): boolean {
    return this.onboarding.currentStepId() === step.id;
  }

  /** Only the current card has a button; the import panel covers step 1. */
  showsStepAction ( step: OnboardingStep ): boolean {
    return this.isCurrentStep( step ) && step.available && step.id !== 'contacts';
  }

  /** "Good morning, Ada." once there are contacts and the list has loaded. */
  get greeting (): string {
    if ( !this.quiet || this.isFirstRun || this.isEmbedded ) return '';
    const hour = new Date().getHours();
    const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const name = this.onboarding.onboarding()?.firstName;
    return name ? `${part}, ${name}.` : `${part}.`;
  }

  get quietLine (): string {
    const n = this.quiet?.items.length || 0;
    return n ? `${n} ${n === 1 ? 'person is' : 'people are'} going quiet. A short note now keeps them warm.` : 'Nobody’s gone quiet. Here’s how your relationships look.';
  }

  /** Until Outreach is opened once, or the user says not now. */
  get showNeverOpened (): boolean {
    const state = this.setup?.state;
    return !!state && !state.outreachOpenedAt && !state.neverOpenedBannerDismissedAt && !this.neverOpenedDismissed &&
      !this.isFirstRun && !!this.quiet?.readyContactIds.length;
  }

  get weeklyDigest (): boolean {
    return !!this.setup?.state.weeklyDigest;
  }

  quietRole ( item: GoingQuietItem ): string {
    const role = [item.title, item.company].filter( Boolean ).join( ', ' );
    return role ? `${role} · ` : '';
  }

  emailReady (): void {
    const ids = this.quiet?.readyContactIds || [];
    if ( ids.length ) this.outreach.open( ids, `${ids.length} ${ids.length === 1 ? 'contact' : 'contacts'}` );
  }

  emailOne ( item: GoingQuietItem ): void {
    this.outreach.open( [item.contactId], item.name );
  }

  async snooze ( item: GoingQuietItem ): Promise<void> {
    if ( !this.quiet ) return;
    this.quiet = { ...this.quiet, items: this.quiet.items.filter( ( i ) => i.contactId !== item.contactId ) };
    try {
      await this.goingQuiet.snooze( item.contactId );
    } catch {
      // Back on the list next load; nothing else to undo.
    }
  }

  dismissNeverOpened (): void {
    this.neverOpenedDismissed = true;
    void this.onboarding.update( { dismissNeverOpenedBanner: true } );
  }

  async setWeekly ( on: boolean ): Promise<void> {
    await this.onboarding.update( { weeklyDigest: on } );
  }

  trackByContact ( _index: number, item: GoingQuietItem ): string {
    return item.contactId;
  }

  private async loadGoingQuiet (): Promise<void> {
    try {
      this.quiet = await this.goingQuiet.load();
    } catch {
      this.quiet = null;
    }
  }

  pickSource ( source: ImportSource ): void {
    openImportSource( source, this.router, this.contactState );
  }

  private stepDone ( id: OnboardingStep['id'] ): boolean {
    return !!this.setup?.steps.find( ( step ) => step.id === id )?.done;
  }

  ngOnDestroy (): void {
    this.loggedInSubscription?.unsubscribe();
    this.authContextSubscription?.unsubscribe();
    this.pageActionsService.clearPageActions( 'contact-home-cockpit' );
    this.assistantBus.clearPageContext();
  }

  ngAfterViewInit (): void {
    window.scrollTo( 0, 0 );
  }

  openAddContact (): void {
    this.contactState.resetContact();
    void this.router.navigate( ['/contact-edit'] );
  }

  async logOut (): Promise<void> {
    await this.authService.signOut();
    await this.router.navigate( ['/'] );
  }

  private publishPageActions (): void {
    this.pageActionsService.setPageActions( {
      pageId: 'contact-home-cockpit',
      context: {
        pageId: 'contact-home-cockpit',
        feature: 'contacts',
        entityType: 'contact',
        mode: 'dashboard'
      },
      actions: this.buildPageActions()
    } );
  }

  private buildPageActions (): PageAction[] {
    return [
      {
        id: 'contact-cockpit-add-contact',
        label: 'Add',
        icon: 'fa-solid fa-user-plus',
        kind: 'callback',
        order: 10,
        group: 'context',
        handler: () => this.openAddContact()
      },
      {
        id: 'contact-cockpit-contact-list',
        label: 'Contact List',
        icon: 'fa-solid fa-address-book',
        kind: 'route',
        route: '/contact-list',
        order: 20,
        group: 'context'
      },
      {
        id: 'contact-cockpit-import',
        label: 'Import',
        icon: 'fa-solid fa-file-import',
        kind: 'route',
        route: '/contact-import',
        order: 30,
        group: 'context'
      },
      {
        id: 'contact-cockpit-pipeline',
        label: 'Pipeline',
        icon: 'fa-solid fa-chart-line',
        kind: 'route',
        route: '/contact-deal-flow',
        order: 40,
        group: 'context'
      }
    ];
  }

  private recomputeDashboardDerivedState (): void {
    this.momentumScore = this.computeMomentumScore();
    this.healthMeters = this.computeHealthMeters().map( ( meter ) => ( { ...meter, tint: METER_TINTS[meter.id] || 'blue' } ) );
    this.diagnosisRows = this.computeDiagnosisRows();
    this.appStatusSummary = this.computeAppStatusSummary();
  }

  private computeMomentumScore (): number {
    const counts = this.activeDashboardCounts;
    if ( !counts.totalContacts ) return 0;

    const numerator = ( counts.validEmailContacts || 0 ) + ( counts.enrichedContacts || 0 ) + ( counts.reconfiguredContacts || 0 );
    return Math.round( ( numerator / ( counts.totalContacts * 3 ) ) * 100 );
  }

  get activeDashboardCounts (): NetworkDashboardCounts {
    return this.dashboardCounts ?? this.emptyDashboardCounts;
  }

  private computeHealthMeters (): NetworkHealthMeter[] {
    const counts = this.activeDashboardCounts;
    const totalContacts = counts.totalContacts || 0;
    const missingReachability = Math.max( 0, totalContacts - counts.validEmailContacts );
    const missingEnrichment = Math.max( 0, totalContacts - counts.enrichedContacts );
    const missingNextMove = Math.max( 0, totalContacts - counts.reconfiguredContacts );

    return [
      {
        id: 'relationship-health',
        label: 'Relationship health',
        value: this.percentValue( totalContacts - counts.contactsNeedingFollowUp, Math.max( totalContacts, counts.contactsNeedingFollowUp, 1 ) ),
        max: 100,
        tone: this.isLoggedIn ? this.healthToneFromSeverity( this.severityFromIssue( counts.contactsNeedingFollowUp, Math.max( counts.importantContacts, totalContacts ) ) ) : 'info',
        detail: this.isLoggedIn
          ? `${counts.contactsNeedingFollowUp} relationships need attention now.`
          : 'Waiting for live relationship signals.'
      },
      {
        id: 'data-readiness',
        label: 'Data readiness',
        value: this.percentValue( counts.enrichedContacts, totalContacts || 1 ),
        max: 100,
        tone: this.isLoggedIn ? this.healthToneFromSeverity( this.severityFromIssue( missingEnrichment, totalContacts ) ) : 'info',
        detail: this.isLoggedIn
          ? `${missingEnrichment} records still need enrichment.`
          : 'Data readiness will light up once the network is connected.'
      },
      {
        id: 'reachability',
        label: 'Reachability',
        value: this.percentValue( counts.validEmailContacts, totalContacts || 1 ),
        max: 100,
        tone: this.isLoggedIn ? this.healthToneFromSeverity( this.severityFromIssue( missingReachability, totalContacts ) ) : 'info',
        detail: this.isLoggedIn
          ? `${missingReachability} contacts are not safely reachable yet.`
          : 'Email verification remains idle in preview mode.'
      },
      {
        id: 'relief-progress',
        label: 'Relief progress',
        value: this.percentValue( counts.reconfiguredContacts, totalContacts || 1 ),
        max: 100,
        tone: this.isLoggedIn ? this.healthToneFromSeverity( this.severityFromIssue( missingNextMove, totalContacts ) ) : 'info',
        detail: this.isLoggedIn
          ? `${counts.reconfiguredContacts} contacts are ready for the next move.`
          : '16Ahead will start surfacing next moves after sign-in.'
      }
    ];
  }

  private computeDiagnosisRows (): NetworkDiagnosisRow[] {
    const counts = this.activeDashboardCounts;
    const totalContacts = counts.totalContacts || 0;
    const missingReachability = Math.max( 0, totalContacts - counts.validEmailContacts );
    const missingEnrichment = Math.max( 0, totalContacts - counts.enrichedContacts );
    const missingNextMove = Math.max( 0, totalContacts - counts.reconfiguredContacts );

    const rows: Omit<NetworkDiagnosisRow, 'statusTone' | 'severityLabel' | 'reliefLabel'>[] = [
      {
        id: 'relationships-cooling',
        title: 'Relationships are going cold',
        severity: this.severityFromIssue( counts.contactsNeedingFollowUp, Math.max( counts.importantContacts, totalContacts ) ),
        reliefStatus: this.reliefStatusFromIssue( counts.contactsNeedingFollowUp, counts.reconfiguredContacts ),
        symptom: this.isLoggedIn
          ? `${counts.contactsNeedingFollowUp} contacts have gone quiet long enough to risk lost momentum.`
          : '16Ahead watches for relationships that are cooling before they disappear from view.',
        evidence: this.isLoggedIn
          ? `${counts.importantContacts} important contacts are in the active relationship set.`
          : 'Live relationship evidence appears after sign-in.',
        treatment: this.isLoggedIn
          ? '16Ahead is prioritizing relationships by business value and staging the next best follow-ups.'
          : '16Ahead will rank warm relationships and prepare follow-ups once your workspace is connected.',
        relief: this.isLoggedIn
          ? 'Re-engagement begins as the highest-value contacts get a recommended next move.'
          : 'Relief appears when 16Ahead can act on real relationship history.',
        // Proof of relief for cooling relationships is how many are still
        // warm - not staged next moves, which the last row already shows.
        proofLabel: 'Relationships up to date',
        proofValue: Math.max( 0, totalContacts - counts.contactsNeedingFollowUp ),
        proofMax: totalContacts || 1,
        proofDetail: this.isLoggedIn
          ? `${Math.max( 0, totalContacts - counts.contactsNeedingFollowUp )} contacts have been in touch within the last month.`
          : 'Proof stays at zero in preview mode.'
      },
      {
        id: 'contact-data-incomplete',
        title: 'Contact information is incomplete',
        severity: this.severityFromIssue( missingEnrichment, totalContacts ),
        reliefStatus: this.reliefStatusFromIssue( missingEnrichment, counts.enrichedContacts ),
        symptom: this.isLoggedIn
          ? `${missingEnrichment} records are missing enough context to weaken targeting and follow-up quality.`
          : '16Ahead highlights where contact records are too thin to trust.',
        evidence: this.isLoggedIn
          ? `${counts.enrichedContacts} contacts already have expanded profile context.`
          : 'Enrichment evidence appears after sign-in.',
        treatment: this.isLoggedIn
          ? '16Ahead is enriching missing contact information and filling in usable account context.'
          : '16Ahead will enrich missing contact fields once live records are available.',
        relief: this.isLoggedIn
          ? 'The network becomes more usable as records move from incomplete to outreach-ready.'
          : 'Relief appears when more records become usable.',
        proofLabel: 'Records enriched',
        proofValue: counts.enrichedContacts,
        proofMax: totalContacts || 1,
        proofDetail: this.isLoggedIn
          ? `${this.percentValue( counts.enrichedContacts, totalContacts || 1 )}% of the network has expanded context.`
          : 'Preview mode keeps data readiness dark.'
      },
      {
        id: 'emails-unreliable',
        title: 'Contact data cannot be fully trusted',
        severity: this.severityFromIssue( missingReachability, totalContacts ),
        reliefStatus: this.reliefStatusFromIssue( missingReachability, counts.validEmailContacts ),
        symptom: this.isLoggedIn
          ? `${missingReachability} contacts still lack a verified email path for reliable outreach.`
          : '16Ahead flags where reachability is uncertain before outreach starts.',
        evidence: this.isLoggedIn
          ? `${counts.validEmailContacts} contacts are currently safe to reach by email.`
          : 'Verification proof appears after sign-in.',
        treatment: this.isLoggedIn
          ? '16Ahead is verifying email addresses and isolating records that would weaken outreach.'
          : '16Ahead will verify email addresses once the network is live.',
        relief: this.isLoggedIn
          ? 'Bounce risk falls as more of the network becomes safely reachable.'
          : 'Relief appears once reachability can be measured.',
        proofLabel: 'Reachable contacts',
        proofValue: counts.validEmailContacts,
        proofMax: totalContacts || 1,
        proofDetail: this.isLoggedIn
          ? `${this.percentValue( counts.validEmailContacts, totalContacts || 1 )}% of contacts are reachable right now.`
          : 'Preview mode keeps reachability at zero.'
      },
      {
        id: 'next-moves-missing',
        title: 'Opportunities are becoming inactive',
        severity: this.severityFromIssue( missingNextMove, totalContacts ),
        reliefStatus: this.reliefStatusFromIssue( missingNextMove, counts.reconfiguredContacts ),
        symptom: this.isLoggedIn
          ? `${missingNextMove} contacts still do not have a recommended next move attached to them.`
          : '16Ahead surfaces where opportunity motion is missing before the pipeline stalls.',
        evidence: this.isLoggedIn
          ? `${counts.subscriberContacts} subscribed contacts are already showing stronger intent signals.`
          : 'Momentum evidence turns on once your audience data is connected.',
        treatment: this.isLoggedIn
          ? '16Ahead is identifying dormant opportunities, monitoring relationship activity, and recommending who should be contacted next.'
          : '16Ahead will monitor opportunity motion and recommend next actions after sign-in.',
        relief: this.isLoggedIn
          ? 'More opportunities stay active as recommended next moves accumulate.'
          : 'Relief appears when 16Ahead can observe and treat real opportunity drift.',
        proofLabel: 'Active next steps',
        proofValue: counts.reconfiguredContacts,
        proofMax: totalContacts || 1,
        proofDetail: this.isLoggedIn
          ? `${counts.subscriberContacts} contacts are already leaning in while ${counts.reconfiguredContacts} have a staged next move.`
          : 'Preview mode shows the same care cycle with inactive proof.'
      }
    ];

    return rows.map( ( row ): NetworkDiagnosisRow => ( {
      ...row,
      statusTone: this.statusTone( row.reliefStatus ),
      severityLabel: this.severityLabel( row.severity ),
      reliefLabel: this.reliefLabel( row.reliefStatus )
    } ) );
  }

  private computeAppStatusSummary (): string {
    if ( !this.isLoggedIn ) {
      return '16Ahead is standing by. Connect the relationship graph to turn diagnosis, treatment, and relief monitoring on.';
    }

    const counts = this.activeDashboardCounts;
    return `16Ahead is treating relationship drift for ${counts.contactsNeedingFollowUp} contacts, enriching ${Math.max( 0, counts.totalContacts - counts.enrichedContacts )} incomplete records, and staging ${counts.reconfiguredContacts} next moves.`;
  }

  trackById ( _index: number, item: { id: string } ): string {
    return item.id;
  }

  setLoggedIn () {
    this.loggedInSubscription?.unsubscribe();
    this.loggedInSubscription = this.authService.isLoggedIn().subscribe( loggedIn => {
      this.isLoggedIn = loggedIn;
      if ( loggedIn && !this.isEmbedded ) {
        void this.onboarding.refresh();
        void this.loadGoingQuiet();
      }
      if ( !loggedIn ) this.quiet = null;
      this.recomputeDashboardDerivedState();
    } );
  }

  private watchAuthContext (): void {
    this.authContextSubscription?.unsubscribe();
    this.authContextSubscription = combineLatest( [
      this.authService.getTenantId(),
      this.authService.getUser()
    ] ).subscribe( ( [tenantId, user] ) => {
      const nextContext = this.normalizeAuthContext( tenantId, user );
      const nextKey = nextContext ? `${nextContext.tenantId}|${nextContext.userId}|${nextContext.userEmail}` : '';

      if ( nextKey === this.lastAuthContextKey ) {
        return;
      }

      this.lastAuthContextKey = nextKey;

      if ( !nextContext ) {
        this.limits = null;
        this.limitsError = '';
        this.isLoadingLimits = false;
        this.dashboardCounts = null;
        this.dashboardCountsError = '';
        this.isLoadingDashboardCounts = false;
        this.recomputeDashboardDerivedState();
        this.refreshUsageState();
        this.publishPageContext();
        return;
      }

      void this.loadNetworkLimits( nextContext );
      void this.fetchDashboardCounts( nextContext );
    } );
  }

  private normalizeAuthContext ( tenantId: string | null | undefined, user: any ): NetworkAuthContext | null {
    const normalizedTenantId = String( tenantId || '' ).trim();
    const normalizedUserId = String( user?.uid || '' ).trim();
    const normalizedUserEmail = String( user?.email || '' ).trim().toLowerCase();

    if ( !normalizedTenantId || !normalizedUserId ) {
      return null;
    }

    return {
      tenantId: normalizedTenantId,
      userId: normalizedUserId,
      userEmail: normalizedUserEmail
    };
  }

  private async loadNetworkLimits ( authContext: NetworkAuthContext ): Promise<void> {
    if ( !authContext.tenantId || !authContext.userId ) {
      this.limits = null;
      this.limitsError = '';
      this.refreshUsageState();
      this.publishPageContext();
      return;
    }

    this.isLoadingLimits = true;
    this.limitsError = '';
    this.refreshUsageState();

    try {
      const response = await fetch( `${environment.backendURL}/network/limits?tenantId=${encodeURIComponent( authContext.tenantId )}`, {
        headers: await this.buildAuthHeaders( authContext )
      } );
      const result = await response.json().catch( () => ( {} ) );

      if ( !response.ok ) {
        throw new Error( result?.message || 'Unable to load network limits.' );
      }

      this.limits = {
        currentCount: Number( result?.currentCount ) || 0,
        baseLimit: Number( result?.baseLimit ) || 1000,
        extraPacks: Number( result?.extraPacks ) || 0,
        effectiveLimit: Number( result?.effectiveLimit ) || 0,
        remaining: Number( result?.remaining ) || 0,
      };
      this.refreshUsageState();
      this.publishPageContext();
      this.maybePublishContactLimitNudge();
    } catch ( error: any ) {
      const rawMessage = String( error?.message || '' ).trim();
      this.limitsError = rawMessage === 'Authentication required for this data.'
        ? 'We could not verify your session for contact capacity yet. Please refresh and try again.'
        : ( rawMessage || 'Unable to load network limits.' );
      this.limits = null;
      this.refreshUsageState();
      this.publishPageContext();
    } finally {
      this.isLoadingLimits = false;
      this.refreshUsageState();
    }
  }

  private async fetchDashboardCounts ( authContext: NetworkAuthContext ): Promise<void> {
    if ( !authContext.tenantId ) {
      this.dashboardCounts = null;
      this.dashboardCountsError = '';
      this.recomputeDashboardDerivedState();
      return;
    }

    this.isLoadingDashboardCounts = true;
    this.dashboardCountsError = '';
    this.publishPageContext();

    try {
      const response = await fetch( `${environment.backendURL}/network/dashboard-counts?tenantId=${encodeURIComponent( authContext.tenantId )}`, {
        headers: await this.buildAuthHeaders( authContext )
      } );
      const result = await response.json().catch( () => ( {} ) );

      if ( !response.ok ) {
        throw new Error( result?.message || 'Unable to load network dashboard counts.' );
      }

      this.dashboardCounts = {
        totalContacts: Number( result?.totalContacts ) || 0,
        validEmailContacts: Number( result?.validEmailContacts ) || 0,
        enrichedContacts: Number( result?.enrichedContacts ) || 0,
        reconfiguredContacts: Number( result?.reconfiguredContacts ) || 0,
        contactsNeedingFollowUp: Number( result?.contactsNeedingFollowUp ) || 0,
        subscriberContacts: Number( result?.subscriberContacts ) || 0,
        importantContacts: Number( result?.importantContacts ) || 0,
      };
    } catch ( error: any ) {
      this.dashboardCountsError = String( error?.message || '' ).trim() || 'Unable to load network dashboard counts.';
      this.dashboardCounts = null;
    } finally {
      this.isLoadingDashboardCounts = false;
      this.recomputeDashboardDerivedState();
      // Counts and limits load in parallel - republish so TODD's guidance
      // card sees the real totals instead of the empty placeholder.
      this.publishPageContext();
    }
  }

  private async buildAuthHeaders ( authContext: NetworkAuthContext ): Promise<HeadersInit> {
    const headers: Record<string, string> = {
      'x-tenant-id': authContext.tenantId,
      'x-user-id': authContext.userId,
      ...( await idTokenHeader() ),
    };

    if ( authContext.userEmail ) {
      headers['x-user-email'] = authContext.userEmail;
    }

    return headers;
  }

  private maybePublishContactLimitNudge (): void {
    if ( !this.isAtContactLimit || this.hasPushedLimitAssistantNudge ) return;

    this.assistantBus.pushTranscript( {
      role: 'assistant',
      content: this.contactLimitAssistantMessage
    } );
    this.assistantBus.markAssistantUnread();
    this.assistantBus.setSignalReady();
    this.hasPushedLimitAssistantNudge = true;
  }

  private publishPageContext (): void {
    const counts = this.dashboardCounts || this.emptyDashboardCounts;
    this.assistantBus.setPageContext( {
      feature: 'contacts',
      page: 'contact-home',
      route: this.router.url || '/app',
      mode: 'dashboard',
      title: 'Relationships',
      description: 'Live relationship health, diagnosis, treatment, and proof.',
      allowedActions: [
        'open_pipeline',
        'add_contact',
        'import_contacts'
      ],
      summary: {
        isAuthenticated: this.isLoggedIn,
        interactionMode: this.isLoggedIn ? 'member' : 'guest',
        hasNetworkFeaturesPage: true,
        isLoadingDashboardCounts: this.isLoadingDashboardCounts,
        totalContacts: counts.totalContacts,
        validEmailContacts: counts.validEmailContacts,
        enrichedContacts: counts.enrichedContacts,
        reconfiguredContacts: counts.reconfiguredContacts,
        contactsNeedingFollowUp: counts.contactsNeedingFollowUp,
        subscriberContacts: counts.subscriberContacts,
        importantContacts: counts.importantContacts,
        currentCount: this.limits?.currentCount || 0,
        effectiveLimit: this.limits?.effectiveLimit || 0,
        usagePercent: this.usagePercent,
        remaining: this.limits?.remaining || 0,
        atContactLimit: this.isAtContactLimit,
        blockerMessage: this.isAtContactLimit ? this.contactLimitAssistantMessage : '',
      },
      dataPreview: {
        importRoute: '/contact-import',
        pipelineRoute: '/contact-deal-flow',
        contactListRoute: '/contact-list',
        outreachRoute: 'https://app.16ahead.com/outreach/app',
        remaining: this.limits?.remaining || 0,
        atContactLimit: this.isAtContactLimit,
        suggestedAssistantNudge: this.isAtContactLimit ? this.contactLimitAssistantMessage : '',
      }
    } );
  }

  private refreshUsageState (): void {
    const effectiveLimit = Number( this.limits?.effectiveLimit ) || 0;
    const currentCount = Number( this.limits?.currentCount ) || 0;
    const remaining = Number( this.limits?.remaining ) || 0;

    this.isUnlimitedCapacity = effectiveLimit >= ContactHomeComponent.UNLIMITED_CAPACITY_THRESHOLD;
    this.usagePercent = effectiveLimit <= 0 || this.isUnlimitedCapacity
      ? 0
      : Math.max( 0, Math.min( 100, Math.round( ( currentCount / effectiveLimit ) * 100 ) ) );

    if ( this.isUnlimitedCapacity ) {
      this.usageWarning = '';
      this.usageWarningLevel = 'safe';
    } else if ( this.usagePercent >= 100 ) {
      this.usageWarning = 'At 100% of contact capacity.';
      this.usageWarningLevel = 'full';
    } else if ( this.usagePercent >= 90 ) {
      this.usageWarning = 'Over 90% of contact capacity.';
      this.usageWarningLevel = 'danger';
    } else if ( this.usagePercent >= 80 ) {
      this.usageWarning = 'Over 80% of contact capacity.';
      this.usageWarningLevel = 'warning';
    } else {
      this.usageWarning = '';
      this.usageWarningLevel = 'safe';
    }

    this.isAtContactLimit = effectiveLimit > 0 && remaining <= 0;
  }

  /** Percent of max, 0–100, for the rings. */
  pct ( value: number, max: number ): number {
    if ( !max ) return Math.max( 0, Math.min( 100, Math.round( value || 0 ) ) );
    return Math.max( 0, Math.min( 100, Math.round( ( ( value || 0 ) / max ) * 100 ) ) );
  }

  share ( part: number, total: number ): number {
    return total > 0 ? ( part / total ) * 100 : 0;
  }

  /** Network ring colours: green ≥70, amber 40–69, red below 40. */
  tier ( percent: number ): 'high' | 'mid' | 'low' {
    return percent >= 70 ? 'high' : percent >= 40 ? 'mid' : 'low';
  }

  /** LED: green improving, blue TODD working, red needs relief, grey for guests. */
  ledTone ( status: ReliefStatus ): 'green' | 'blue' | 'red' | 'idle' {
    if ( !this.isLoggedIn ) return 'idle';
    if ( status === 'improving' || status === 'relief-delivered' ) return 'green';
    if ( status === 'needs-relief' || status === 'needs-user-decision' ) return 'red';
    return 'blue';
  }

  severityTint ( severity: SeverityLevel ): string {
    if ( severity === 'critical' || severity === 'high' ) return 'red';
    if ( severity === 'medium' ) return 'yellow';
    if ( severity === 'low' ) return 'green';
    return 'grey';
  }

  statusTint ( status: ReliefStatus ): string {
    const tone = this.ledTone( status );
    return tone === 'idle' ? 'grey' : tone;
  }

  statusTone ( status: ReliefStatus ): StatusLedTone {
    if ( !this.isLoggedIn ) {
      return 'idle';
    }

    switch ( status ) {
      case 'relief-delivered':
      case 'improving':
        return 'positive';
      case 'todd-working':
        return 'attention';
      case 'watching':
        return 'info';
      case 'needs-relief':
      case 'needs-user-decision':
        return 'warn';
      default:
        return 'idle';
    }
  }

  severityLabel ( severity: SeverityLevel ): string {
    switch ( severity ) {
      case 'critical': return 'Critical';
      case 'high': return 'High';
      case 'medium': return 'Medium';
      case 'low': return 'Low';
      default: return 'Info';
    }
  }

  reliefLabel ( status: ReliefStatus ): string {
    if ( !this.isLoggedIn ) {
      return 'Preview';
    }

    switch ( status ) {
      case 'needs-relief': return 'Needs Relief';
      case 'todd-working': return '16Ahead Is Working';
      case 'improving': return 'Improving';
      case 'relief-delivered': return 'Relief Delivered';
      case 'watching': return 'Watching';
      case 'needs-user-decision': return 'Needs Your Decision';
      default: return 'Insufficient Information';
    }
  }

  private percentValue ( value: number, max: number ): number {
    const safeMax = Math.max( 1, max || 0 );
    const safeValue = Math.max( 0, Math.min( safeMax, value || 0 ) );

    return Math.round( ( safeValue / safeMax ) * 100 );
  }

  private severityFromIssue ( affected: number, total: number ): SeverityLevel {
    const safeAffected = Math.max( 0, affected || 0 );
    const safeTotal = Math.max( 0, total || 0 );

    if ( safeAffected <= 0 ) {
      return 'low';
    }

    if ( safeTotal <= 0 ) {
      return safeAffected >= 10 ? 'high' : 'medium';
    }

    const ratio = safeAffected / safeTotal;

    if ( ratio >= 0.75 ) return 'critical';
    if ( ratio >= 0.45 ) return 'high';
    if ( ratio >= 0.2 ) return 'medium';
    return 'low';
  }

  private reliefStatusFromIssue ( affected: number, treated: number ): ReliefStatus {
    if ( !this.isLoggedIn ) {
      return 'insufficient-information';
    }

    const safeAffected = Math.max( 0, affected || 0 );
    const safeTreated = Math.max( 0, treated || 0 );

    if ( safeAffected <= 0 && safeTreated <= 0 ) {
      return 'watching';
    }

    if ( safeAffected <= 0 ) {
      return 'relief-delivered';
    }

    if ( safeTreated <= 0 ) {
      return 'needs-relief';
    }

    if ( safeTreated >= safeAffected ) {
      return 'improving';
    }

    return 'todd-working';
  }

  private healthToneFromSeverity ( severity: SeverityLevel ): ArcGaugeTone {
    switch ( severity ) {
      case 'critical':
      case 'high':
        return 'warn';
      case 'medium':
        return 'attention';
      default:
        return 'positive';
    }
  }

}
