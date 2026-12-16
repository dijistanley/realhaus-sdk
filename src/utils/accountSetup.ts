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
 * A real date of birth: a past date. Empty, zero, unparseable and today-or-later values (the form
 * used to default to today) all count as missing.
 */
export const isValidDateOfBirth = (value?: number | null, now: number = Date.now()): boolean => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  return value < startOfToday.getTime();
};

/** The setup state the gates read. Each app adds what else it tracks (email, payouts, terms). */
export interface IAccountSetupStatus {
  USER_PROFILE_COMPLETE: boolean;
  IDENTITY_VERIFIED: boolean;
  /** Required profile fields still blank; empty exactly when USER_PROFILE_COMPLETE. */
  MISSING_PROFILE_FIELDS?: ProfileFieldKey[];
  /** A real (past) date of birth is on file. Identity verification needs it. */
  DATE_OF_BIRTH_PRESENT?: boolean;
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

  const identity: ISetupItem = {
    id: 'identity',
    title: 'Verify your identity',
    detail: identityDone
      ? 'Your government ID is verified.'
      : steps?.DATE_OF_BIRTH_PRESENT === false
        ? 'Add your date of birth as it appears on your ID, then check your government ID.'
        : 'Check your government ID. Have it with you.',
    done: identityDone,
  };

  return [profile, identity];
};

/** What still blocks the gates. Empty when the user can proceed. */
export const getSetupItems = (steps?: IAccountSetupStatus | null): ISetupItem[] =>
  getSetupChecklist(steps).filter((item) => !item.done);

/** The gate decision: profile complete and identity verified. */
export const isSetupComplete = (steps?: IAccountSetupStatus | null): boolean =>
  !!steps?.IDENTITY_VERIFIED && !!steps.USER_PROFILE_COMPLETE;
