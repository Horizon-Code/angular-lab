package dev.horizoncode.financebff.application;

/**
 * Port: who the current client is. Until authentication lands (phase 5) a single demo client;
 * then the subject of the session. Every read and write is scoped to this id.
 */
public interface CurrentClientPort {

  String clientId();
}
