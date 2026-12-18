import { IIDVerification } from '../interfaces/identityVerification';
import { IProfile } from '../interfaces/user';

/**
 * Account setup rules shared by the web app and the mobile app: what the identity gates check
 * (profile complete and identity verified) and how what is left is described, so both apps block
 * the same people and say the same thing.
 */

export type ProfileFieldKey = 'firstname' | 'lastname' | 'phoneNumber' | 'gender';

/** The fields a complete profile needs, in the order the personal-info form shows them. */
export const REQUIRED_PROFILE_FIELDS: { key: ProfileFieldKey; label: string }[] = [
  { key: 'firstname', label: 'first name' },
  { key: 'lastname', label: 'last name' },
  { key: 'gender', label: 'gender' },
  { key: 'phoneNumber', label: 'phone number' },
];

/** Nothing entered: blank, or only the "+1" the phone input pre-fills. */
export const isEmptyPhoneNumber = (phoneNumber?: string): boolean => {
  const digits = (phoneNumber ?? '').replace(/\D/g, '');
  return digits === '' || digits === '1';
};

const hasText = (value?: string | null) => typeof value === 'string' && value.trim() !== '';

/** Required profile fields that are blank. The phone input pre-fills "+1", which is not a number. */
export const getMissingProfileFields = (profile?: Partial<IProfile> | null): ProfileFieldKey[] =>
  REQUIRED_PROFILE_FIELDS.filter(({ key }) =>
    key === 'phoneNumber'
      ? isEmptyPhoneNumber(profile?.phoneNumber)
      : !hasText(profile?.[key] as string | undefined),
  ).map(({ key }) => key);

/**
 * A real date of birth: a day before today. Empty, zero, unparseable and today-or-later values (the
 * form used to default to today) all count as missing. A date of birth is a calendar day stored as
 * UTC midnight (see dateOfBirth.ts); older values saved at local midnight in Canada fall on the same
 * UTC day, so both pass or fail alike.
 */
export const isValidDateOfBirth = (value?: number | null, now: number = Date.now()): boolean => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  const today = new Date(now);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayAsDateOfBirth = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return value < Math.min(startOfToday.getTime(), todayAsDateOfBirth);
};

/**
 * Where the user's ID check stands. Persona tells our server the result by webhook, usually about a
 * minute after the user finishes, so between finishing and the result the check is "checking".
 */
export type IdentityCheckState = 'not_started' | 'checking' | 'verified' | 'declined';

/**
 * The note an app keeps on the device when the user finishes Persona's flow: which inquiry and when.
 * The server is the only one that writes the result, so this is how the app knows a check is under way.
 */
export interface IIdentityCheckSubmission {
  inquiryId: string;
  submittedAt: number;
}

export interface IIdentityCheck {
  state: IdentityCheckState;
  /** Still checking well after the result usually arrives: the user may want to try again. */
  slow: boolean;
}

/**
 * The server's answer to "where does my ID check stand?" (`POST /persona/check-verification`). The
 * server asks Persona about the user's latest inquiry and, when Persona has a result that the webhook
 * has not delivered yet, applies it as the webhook would (the apps then see it on the user's profile).
 * `submission` is set while Persona holds the user's submission without a result, so any device can
 * show "checking", not only the one the user finished on.
 */
export interface IIdentityCheckRefresh {
  state: IdentityCheckState;
  submission?: IIdentityCheckSubmission;
}

/** A check is "slow" after this long. Results usually arrive within a minute or two. */
export const IDENTITY_CHECK_SLOW_MS = 10 * 60 * 1000;
/** A submission older than this no longer counts as a check under way. */
export const IDENTITY_CHECK_SUBMISSION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The ID check state from what the apps can read: the user's isVerified (set by the server), their
 * idVerifications record (status set by the server: '' while open, 'completed' or 'declined'), and
 * the submission the device noted when the user finished. A new inquiry resets the record's status
 * to '', so 'declined' always means the latest check was declined.
 */
export const identityCheckState = ({
  isVerified,
  verification,
  submission,
  now = Date.now(),
}: {
  isVerified?: boolean | null;
  verification?: Partial<IIDVerification> | null;
  submission?: IIdentityCheckSubmission | null;
  now?: number;
}): IIdentityCheck => {
  if (isVerified) return { state: 'verified', slow: false };
  if (verification?.status === 'declined') return { state: 'declined', slow: false };

  const age = submission ? now - submission.submittedAt : Infinity;
  // The record names the inquiry the user last started; a submission for an older one is stale.
  const sameInquiry =
    !!submission &&
    (!verification?.vendorContextId || verification.vendorContextId === submission.inquiryId);
  if (sameInquiry && age < IDENTITY_CHECK_SUBMISSION_TTL_MS) {
    return { state: 'checking', slow: age > IDENTITY_CHECK_SLOW_MS };
  }
  return { state: 'not_started', slow: false };
};

/** Whether the user can start (or restart) an ID check: not while one is under way, unless it is slow. */
export const canStartIdentityCheck = (check?: IIdentityCheck | null): boolean =>
  !check || check.state === 'not_started' || check.state === 'declined' || (check.state === 'checking' && check.slow);

/** What to tell the user about their ID check, for the states that need words beyond the checklist's. */
export const IDENTITY_CHECK_MESSAGES = {
  submitted: "ID submitted. We're checking it now, which usually takes about a minute.",
  checking: "We're checking your ID. This usually takes about a minute.",
  slow: 'This is taking longer than usual. You can check your ID again, or contact us at hello@realhaus.ca.',
  verified: 'Your ID is verified.',
  declined: "We couldn't verify your ID. Make sure your name and date of birth match your ID exactly, then try again.",
} as const;

/** The setup state the gates read. Each app adds what else it tracks (email, payouts, terms). */
export interface IAccountSetupStatus {
  USER_PROFILE_COMPLETE: boolean;
  IDENTITY_VERIFIED: boolean;
  /** Required profile fields still blank; empty exactly when USER_PROFILE_COMPLETE. */
  MISSING_PROFILE_FIELDS?: ProfileFieldKey[];
  /** A real (past) date of birth is on file. Identity verification needs it. */
  DATE_OF_BIRTH_PRESENT?: boolean;
  /** Where the ID check stands, when the app knows (see identityCheckState). */
  IDENTITY_CHECK?: IIdentityCheck;
}

/** The gate part of the setup state, from the user's profile. */
export const accountSetupStatus = (profile?: Partial<IProfile> | null): IAccountSetupStatus => {
  const missing = getMissingProfileFields(profile);
  return {
    USER_PROFILE_COMPLETE: missing.length === 0,
    MISSING_PROFILE_FIELDS: missing,
    DATE_OF_BIRTH_PRESENT: isValidDateOfBirth(profile?.dateOfBirth),
    IDENTITY_VERIFIED: !!profile?.isVerified,
  };
};

export interface ISetupItem {
  id: 'profile' | 'identity' | 'payouts' | 'listing';
  title: string;
  /** What exactly is left, in plain words. */
  detail: string;
  done: boolean;
  /** Not done, but nothing for the user to do: we're waiting on a result (the ID check). */
  checking?: boolean;
}

const labelFor = (key: ProfileFieldKey) =>
  REQUIRED_PROFILE_FIELDS.find((f) => f.key === key)?.label ?? key;

/** Both setup steps with their state. Done items stay in the list so a checklist can show progress. */
export const getSetupChecklist = (steps?: IAccountSetupStatus | null): ISetupItem[] => {
  const profileDone = !!steps?.USER_PROFILE_COMPLETE;
  const identityDone = !!steps?.IDENTITY_VERIFIED;
  const missingFields = steps?.MISSING_PROFILE_FIELDS ?? [];

  const profile: ISetupItem = {
    id: 'profile',
    title: 'Complete your profile',
    detail: profileDone
      ? 'Name, gender and phone number are filled in.'
      : missingFields.length > 0
        ? `Still needed: ${missingFields.map(labelFor).join(', ')}.`
        : 'Fill in your name, gender and phone number.',
    done: profileDone,
  };

  const check = steps?.IDENTITY_CHECK;
  const checking = !identityDone && check?.state === 'checking';
  const identity: ISetupItem = {
    id: 'identity',
    title: 'Verify your identity',
    detail: identityDone
      ? 'Your government ID is verified.'
      : checking
        ? check?.slow
          ? IDENTITY_CHECK_MESSAGES.slow
          : IDENTITY_CHECK_MESSAGES.checking
        : check?.state === 'declined'
          ? IDENTITY_CHECK_MESSAGES.declined
          : steps?.DATE_OF_BIRTH_PRESENT === false
            ? 'Add your date of birth as it appears on your ID, then check your government ID.'
            : 'Check your government ID. Have it with you.',
    done: identityDone,
    checking: checking && !check?.slow,
  };

  return [profile, identity];
};

/** What still blocks the gates. Empty when the user can proceed. */
export const getSetupItems = (steps?: IAccountSetupStatus | null): ISetupItem[] =>
  getSetupChecklist(steps).filter((item) => !item.done);

/** The gate decision: profile complete and identity verified. */
export const isSetupComplete = (steps?: IAccountSetupStatus | null): boolean =>
  !!steps?.IDENTITY_VERIFIED && !!steps.USER_PROFILE_COMPLETE;

/** The landlord checklist also needs to know whether the payout (Stripe Connect) account is ready. */
export interface ILandlordSetupStatus extends IAccountSetupStatus {
  PAYOUT_ACCT_SETUP?: boolean;
}

/**
 * The landlord's dashboard checklist: the two gate steps plus what a landlord needs before rent can
 * flow, in the order they are done. `hasRental` is true once the landlord has a listing or a lease on
 * Realhaus (a lease added with "Add existing lease" counts: that landlord is already set up to rent).
 * Payouts need a verified identity first, because Connect Account sits behind the same gate.
 */
export const getLandlordSetupChecklist = (
  steps: ILandlordSetupStatus | null | undefined,
  { hasRental }: { hasRental: boolean },
): ISetupItem[] => {
  const payoutsDone = !!steps?.PAYOUT_ACCT_SETUP;
  const identityDone = !!steps?.IDENTITY_VERIFIED;

  const payouts: ISetupItem = {
    id: 'payouts',
    title: 'Connect your bank account',
    detail: payoutsDone
      ? 'Your bank account is connected. Rent is paid out to it.'
      : identityDone
        ? 'This is where your rent is paid out to you.'
        : 'This is where your rent is paid out to you. Verify your identity first.',
    done: payoutsDone,
  };

  const listing: ISetupItem = {
    id: 'listing',
    title: 'Add your first listing',
    detail: hasRental
      ? 'Your first rental is set up.'
      : 'List a unit so tenants can find it and apply.',
    done: hasRental,
  };

  return [...getSetupChecklist(steps), payouts, listing];
};

/** What is still left on the landlord's checklist. Empty when the dashboard can show its normal view. */
export const getLandlordSetupItems = (
  steps: ILandlordSetupStatus | null | undefined,
  facts: { hasRental: boolean },
): ISetupItem[] => getLandlordSetupChecklist(steps, facts).filter((item) => !item.done);
