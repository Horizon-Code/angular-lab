package dev.horizoncode.financebff.api;

/** The single public prefix of this service. The ingress and the dev proxy route it here. */
public final class ApiPaths {

  public static final String BASE = "/api/finance";

  /** What a preview id may look like on the wire; anything else is a malformed request (400). */
  public static final String PREVIEW_ID = "[A-Za-z0-9_-]{1,64}";

  /** What an order reference may look like on the wire (ORD-000042). */
  public static final String ORDER_ID = "[A-Za-z0-9_-]{1,40}";

  private ApiPaths() {}
}
