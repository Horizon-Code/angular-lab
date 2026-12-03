import { Routes } from '@angular/router';
import { ReviewPage } from './review-page';
import { TicketPage } from './ticket-page';

/**
 * The buy/sell flow, below the banking product's mount point (spec
 * banking-review-server-preview, entry contract). Only the opaque preview id
 * travels in the URL; every step re-reads the preview from the server on entry.
 * The parent route provides `OrderFlow` (see remote.routes.ts).
 */
export const orderRoutes: Routes = [
  { path: '', component: TicketPage, title: 'Banking · Angular Lab' },
  // AC-23: the review step without an id requests nothing and goes to the ticket (which runs the pending check).
  { path: 'review', pathMatch: 'full', redirectTo: '' },
  { path: 'review/:previewId', component: ReviewPage, data: { step: 'review' }, title: 'Review your order · Banking' },
  { path: 'review/:previewId/documents', component: ReviewPage, data: { step: 'documents' }, title: 'Documents · Banking' },
];
