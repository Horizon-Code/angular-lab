import { Routes } from '@angular/router';
import { ordersListEnabled } from './features';
import { OrderPage } from './order-page';
import { OrdersPage } from './orders-page';
import { ReviewPage } from './review-page';
import { TicketPage } from './ticket-page';

/**
 * The buy/sell flow, below the banking product's mount point (spec
 * banking-review-server-preview, entry contract). Only the opaque preview id
 * travels in the URL; every step re-reads the preview from the server on entry.
 * The parent route provides `OrderFlow` (see remote.routes.ts).
 *
 * The order list, detail and modify form (spec banking-orders): only the order
 * reference travels in the URL; each view re-reads the server on entry (BO-1).
 * Detail and modify are one component (`OrderPage`) with two componentless
 * children, so moving between them keeps the order the server last returned.
 */
export const orderRoutes: Routes = [
  { path: '', component: TicketPage, title: 'Banking · Angular Lab' },
  // AC-23: the review step without an id requests nothing and goes to the ticket (which runs the pending check).
  { path: 'review', pathMatch: 'full', redirectTo: '' },
  { path: 'review/:previewId', component: ReviewPage, data: { step: 'review' }, title: 'Review your order · Banking' },
  { path: 'review/:previewId/documents', component: ReviewPage, data: { step: 'documents' }, title: 'Documents · Banking' },
  // Behind the ordersList feature flag (features.json): hidden, these URLs do not exist.
  { path: 'orders', canMatch: [ordersListEnabled], component: OrdersPage, title: 'Your orders · Banking' },
  {
    path: 'orders/:orderId',
    canMatch: [ordersListEnabled],
    component: OrderPage,
    title: 'Order · Banking',
    children: [
      { path: '', children: [] },
      { path: 'modify', data: { view: 'modify' }, title: 'Modify order · Banking', children: [] },
    ],
  },
];
