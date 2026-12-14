import { logError, logInfo } from "./log";
import { discard } from "./net";

export const COUNTERPARTY_PROTOCOL_STATUSES = [
  "compatible",
  "upgrade_pending",
  "incompatible",
  "unknown",
  "stale",
  "bypassed",
] as const;

export type CounterpartyProtocolStatus =
  (typeof COUNTERPARTY_PROTOCOL_STATUSES)[number];

export type BlockingCounterpartyProtocolStatus = "incompatible" | "unknown";

const VALID_PROTOCOL_STATUSES: ReadonlySet<string> = new Set(
  COUNTERPARTY_PROTOCOL_STATUSES
);

export interface UpstreamProtocolObservation {
  status: CounterpartyProtocolStatus;
  requiredVersion: string | null;
  observedAt: string;
}

export class CounterpartyProtocolError extends Error {
  readonly httpStatus = 503 as const;
  readonly protocolStatus: BlockingCounterpartyProtocolStatus;
  readonly requiredVersion: string | null;

  constructor(
    protocolStatus: BlockingCounterpartyProtocolStatus,
    requiredVersion: string | null = null
  ) {
    const versionSuffix = requiredVersion
      ? ` (required version: ${requiredVersion})`
      : "";
    super(
      `Counterparty API protocol ${protocolStatus}${versionSuffix} (HTTP 503)`
    );
    this.name = "CounterpartyProtocolError";
    this.protocolStatus = protocolStatus;
    this.requiredVersion = requiredVersion;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

let lastObservation: UpstreamProtocolObservation | null = null;

export function parseProtocolStatus(
  headers: Headers
): CounterpartyProtocolStatus | null {
  const raw = headers
    .get("x-counterparty-protocol-status")
    ?.trim()
    .toLowerCase();
  if (!raw || !VALID_PROTOCOL_STATUSES.has(raw)) return null;
  return raw as CounterpartyProtocolStatus;
}

export function parseRequiredVersion(headers: Headers): string | null {
  const raw = headers.get("x-counterparty-required-version")?.trim();
  return raw ? raw : null;
}

export function isProtocolBlockingResponse(res: Response): boolean {
  if (res.status !== 503) return false;
  const proto = parseProtocolStatus(res.headers);
  return proto === "incompatible" || proto === "unknown";
}

export function observeProtocolHeaders(
  res: Response,
  now: () => Date = () => new Date()
): UpstreamProtocolObservation | null {
  const status = parseProtocolStatus(res.headers);
  if (!status) return null;

  const requiredVersion = parseRequiredVersion(res.headers);
  const previous = lastObservation;
  const observation: UpstreamProtocolObservation = {
    status,
    requiredVersion,
    observedAt: now().toISOString(),
  };
  lastObservation = observation;

  const transitioned =
    previous === null ||
    previous.status !== status ||
    previous.requiredVersion !== requiredVersion;

  if (transitioned && status !== "compatible") {
    const fields = {
      protocol_status: status,
      required_version: requiredVersion,
      previous_status: previous?.status ?? null,
      http_status: res.status,
    };
    if (status === "incompatible" || status === "unknown") {
      logError("COUNTERPARTY_PROTOCOL_STATUS", fields);
    } else {
      logInfo("COUNTERPARTY_PROTOCOL_STATUS", fields);
    }
  }

  return observation;
}

export async function throwIfProtocolBlocking(res: Response): Promise<void> {
  if (!isProtocolBlockingResponse(res)) return;
  const status = parseProtocolStatus(
    res.headers
  ) as BlockingCounterpartyProtocolStatus;
  const requiredVersion = parseRequiredVersion(res.headers);
  await discard(res);
  throw new CounterpartyProtocolError(status, requiredVersion);
}

export function getUpstreamProtocolStatus(): UpstreamProtocolObservation | null {
  return lastObservation ? { ...lastObservation } : null;
}

export function resetUpstreamProtocolStatus(): void {
  lastObservation = null;
}
