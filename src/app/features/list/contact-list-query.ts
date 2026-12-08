import { ParamMap } from '@angular/router';

/**
 * The contact list's search box, filled from the address (2026-12-07): Outreach's Look up menu opens
 * network.16ahead.com/contact-list?q=<name or company>. `query` too, the param Find and Lead Vault read.
 */
export function contactListQuery ( params: Pick<ParamMap, 'get'> ): string {
  return String( params.get( 'q' ) || params.get( 'query' ) || '' ).trim().slice( 0, 200 );
}
