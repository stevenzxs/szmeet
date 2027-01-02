import { store } from '../store';

export const MEETING_NOTES_DISABLED_CODE = 'MEETING_NOTES_DISABLED';

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readPath = (root: JsonRecord, path: string[]): unknown => {
  let current: unknown = root;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
};

/**
 * Candidate locations for the room-scoped `meetingNotesEnabled` flag.
 * The backend contract only requires the flag to be exposed on room first paint,
 * so we accept the documented top-level field plus the feature-container paths
 * that the room metadata schema is most likely to carry it in.
 */
const BOOLEAN_CANDIDATE_PATHS: string[][] = [
  ['meetingNotesEnabled'],
  ['meeting_notes_enabled'],
  ['roomFeatures', 'meetingNotesEnabled'],
  ['roomFeatures', 'meeting_notes_enabled'],
  ['roomFeatures', 'insightsFeatures', 'meetingNotesEnabled'],
  ['roomFeatures', 'insightsFeatures', 'meeting_notes_enabled'],
  ['roomFeatures', 'insightsFeatures', 'meetingNotes', 'enabled'],
  ['roomFeatures', 'meetingNotes', 'enabled'],
  ['insightsFeatures', 'meetingNotesEnabled'],
  ['meetingNotes', 'enabled'],
  ['features', 'meetingNotesEnabled'],
  ['features', 'meetingNotes', 'enabled'],
];

const OFF_PROVIDER_PATHS: string[][] = [
  ['meetingNotes', 'provider'],
  ['roomFeatures', 'meetingNotes', 'provider'],
  ['roomFeatures', 'insightsFeatures', 'meetingNotes', 'provider'],
  ['meetingNotesProvider'],
];

function readCandidate(root: JsonRecord): boolean | undefined {
  for (const path of BOOLEAN_CANDIDATE_PATHS) {
    const value = readPath(root, path);
    if (typeof value === 'boolean') return value;
  }
  for (const path of OFF_PROVIDER_PATHS) {
    if (readPath(root, path) === 'off') return false;
  }
  return undefined;
}

/**
 * Resolve whether meeting notes are available for the current room.
 * Missing/unrecognized configuration defaults to enabled so deployments that
 * have not yet rolled out the flag keep the existing behavior.
 */
export function resolveMeetingNotesEnabled(metadata: unknown, fallback = true): boolean {
  if (!isRecord(metadata)) return fallback;
  const value = readCandidate(metadata);
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Extract the flag from the raw room metadata JSON before protobuf parsing so
 * unknown fields survive `ignoreUnknownFields` and old protocol packages.
 */
export function extractMeetingNotesEnabledFromRaw(raw: unknown): boolean | undefined {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  return isRecord(parsed) ? readCandidate(parsed) : undefined;
}

export function isMeetingNotesEnabled(metadata?: unknown): boolean {
  let source = metadata;
  if (source === undefined) {
    const state = store.getState() as
      | { session?: { currentRoom?: { metadata?: unknown } } }
      | undefined;
    source = state?.session?.currentRoom?.metadata;
  }
  return resolveMeetingNotesEnabled(source, true);
}
