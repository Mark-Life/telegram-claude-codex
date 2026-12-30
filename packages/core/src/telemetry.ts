import { Config, Effect, Layer, Option } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Otlp from "effect/observability/Otlp";

/**
 * Parse the standard `OTEL_EXPORTER_OTLP_HEADERS` shape (`k1=v1,k2=v2`) into a
 * header record. Splits on the FIRST `=` per entry so a header value may itself
 * contain `=` (e.g. base64 / `Bearer` tokens). Blank entries are skipped.
 */
export const parseOtlpHeaders = (raw: string) => {
  const headers: Record<string, string> = {};
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq === -1) {
      continue;
    }
    headers[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return headers;
};

/**
 * OTLP forwarder for logs, traces and metrics: off unless
 * `OTEL_EXPORTER_OTLP_ENDPOINT` is set. The JSONL ledger stays authoritative,
 * and credentials come from the env only (`OTEL_EXPORTER_OTLP_HEADERS`).
 */
export const telemetryLayer = Layer.unwrap(
  Effect.gen(function* telemetryLayer() {
    const endpoint = yield* Config.option(
      Config.String("OTEL_EXPORTER_OTLP_ENDPOINT")
    );
    const headers = yield* Config.option(
      Config.String("OTEL_EXPORTER_OTLP_HEADERS")
    );
    return Option.match(endpoint, {
      onNone: () => Layer.empty,
      onSome: (baseUrl) =>
        Otlp.layerJson({
          baseUrl,
          headers: Option.getOrUndefined(Option.map(headers, parseOtlpHeaders)),
          resource: { serviceName: "owner-telegram-bot" },
        }).pipe(Layer.provide(FetchHttpClient.layer)),
    });
  })
);
