import { store } from '../store';
import {
  clearMeetingNotesResponseHints,
  captureMeetingNotesEnabledFromResponse,
  normalizeMeetingNotesFlag,
  readInitialMeetingNotesFlag,
  rememberMeetingNotesEnabledForToken,
} from './meetingNotesEntry';

export {
  captureMeetingNotesEnabledFromResponse,
  clearMeetingNotesResponseHints,
  normalizeMeetingNotesFlag,
  readInitialMeetingNotesFlag,
  rememberMeetingNotesEnabledForToken,
};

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
 * Backend contract: `metadata.extraData.meetingNotesEnabled` (string "true"/"false")
 * and top-level response field `meetingNotesEnabled`. Legacy/feature-container
 * paths remain accepted for compatibility until all backends converge.
 */
const BOOLEAN_CANDIDATE_PATHS: string[][] = [
  ['meetingNotesEnabled'],
  ['meeting_notes_enabled'],
  ['extraData', 'meetingNotesEnabled'],
  ['extraData', 'meeting_notes_enabled'],
  ['metadata', 'extraData', 'meetingNotesEnabled'],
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
  let sawTrue = false;
  for (const path of BOOLEAN_CANDIDATE_PATHS) {
    const value = normalizeMeetingNotesFlag(readPath(root, path));
    if (value === false) return false;
    if (value === true) sawTrue = true;
  }
  for (const path of OFF_PROVIDER_PATHS) {
    if (readPath(root, path) === 'off') return false;
  }
  return sawTrue ? true : undefined;
}

/** Pure resolver for a metadata/response object; missing values fall back. */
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

/**
 * Resolve whether meeting notes are available for the current room.
 * Effective disabled state always wins: if either the room metadata or the
 * entry response says disabled, notes stay disabled even before the first
 * room metadata arrives or if later metadata omits the flag.
 */
export function isMeetingNotesEnabled(metadata?: unknown): boolean {
  let source = metadata;
  if (source === undefined) {
    const state = store.getState() as
      | { session?: { currentRoom?: { metadata?: unknown } } }
      | undefined;
    source = state?.session?.currentRoom?.metadata;
  }
  const explicit = isRecord(source) ? readCandidate(source) : undefined;
  const initial = readInitialMeetingNotesFlag();
  if (explicit === false || initial === false) return false;
  if (typeof explicit === 'boolean') return explicit;
  if (typeof initial === 'boolean') return initial;
  return true;
}
