import { Injectable } from '@angular/core';
import type { OrderDraftRequest } from '@lab/finance-data-access';
import { PRIMARY_OUTLET, type UrlSegmentGroup, type UrlTree } from '@angular/router';

/**
 * The banking product's in-memory state for the current visit (spec
 * banking-review-server-preview, channel "Ticket entries after Back to ticket").
 * Provided by the product's routes; never written to any storage, so a reload
 * forgets it and the pending check offers the preview again.
 *
 * It holds one thing: the draft of the preview whose review the client last
 * left, so that coming back to the ticket from that review (Back to ticket or
 * the browser's back button) shows the draft without the resume prompt (BR-6
 * exception).
 */
@Injectable()
export class OrderFlow {
  private left: { readonly previewId: string; readonly draft: OrderDraftRequest } | null = null;

  /** The review of `previewId` is being left with `draft` to restore (or nothing to restore). */
  leaveReview(previewId: string, draft: OrderDraftRequest | undefined): void {
    this.left = draft ? { previewId, draft } : null;
  }

  /**
   * Called once when the ticket is entered. Returns the draft to show when the
   * client arrived straight from that preview's review; forgets it either way,
   * so a later visit to the ticket runs the pending check again.
   */
  takeReturningDraft(previousUrl: UrlTree | undefined): OrderDraftRequest | null {
    const left = this.left;
    this.left = null;
    if (!left || !previousUrl) return null;
    const segments = primaryPath(previousUrl);
    const review = segments.lastIndexOf('review');
    return review !== -1 && segments[review + 1] === left.previewId ? left.draft : null;
  }
}

/** The decoded path segments of the primary outlet, from the root down. */
function primaryPath(url: UrlTree): string[] {
  const paths: string[] = [];
  for (let group: UrlSegmentGroup | undefined = url.root; group; group = group.children[PRIMARY_OUTLET]) {
    paths.push(...group.segments.map((segment) => segment.path));
  }
  return paths;
}
