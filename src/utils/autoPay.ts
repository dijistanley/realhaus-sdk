import { AutoDebitSetupStatus, FeePaymentFrequency } from '../enums/lease';
import { BillType, IBill } from '../interfaces/bill';

/**
 * Auto-Pay (Stripe PAD) rules shared by the web app, the mobile app and the server, so each
 * answers "is Auto-Pay on", "which bills does it draw" and "may this person pay by bank" the same
 * way.
 */

export type StatusTone = 'success' | 'warning' | 'error' | 'neutral';

export interface StatusInfo {
  label: string;
  tone: StatusTone;
}

/** The parts of a lease the Auto-Pay rules read. */
export interface IAutoPayLease {
  ownerId?: string;
  policies?: { autoPaymentSetup?: boolean };
  autoDebitSetup?: { status?: AutoDebitSetupStatus; stripe?: { customerId?: string } };
  fees?: {
    parkingFee?: number;
    petFee?: number;
    petFeeFrequency?: FeePaymentFrequency;
    smokingFee?: number;
    smokingFeeFrequency?: FeePaymentFrequency;
  };
}

/** How long to wait for the server to confirm a bank authorization before saying "we'll notify you". */
export const PAD_CONFIRM_TIMEOUT_MS = 30_000;
export const PAD_CONFIRM_POLL_MS = 2_000;

export type PadSetupOutcome = 'completed' | 'failed' | 'waiting';

/**
 * What the lease record says about a bank authorization that has just been submitted. The
 * checkout finishing only means the form was filled in: the bank's answer arrives later, by
 * webhook, and is written to `autoDebitSetup.status`.
 */
export const padSetupOutcome = (lease: IAutoPayLease | undefined): PadSetupOutcome => {
  switch (lease?.autoDebitSetup?.status) {
    case AutoDebitSetupStatus.COMPLETED:
      return 'completed';
    case AutoDebitSetupStatus.FAILED:
      return 'failed';
    default:
      return 'waiting';
  }
};

export const autoPaySetupStatus = (status?: AutoDebitSetupStatus): StatusInfo => {
  switch (status) {
    case AutoDebitSetupStatus.COMPLETED:
      return { label: 'Complete', tone: 'success' };
    case AutoDebitSetupStatus.FAILED:
      return { label: 'Failed', tone: 'error' };
    default:
      return { label: 'Incomplete', tone: 'neutral' };
  }
};

/**
 * Auto-pay as the landlord reads it on a lease: one state in plain words.
 *
 * - Off: the lease does not ask the tenant to use Auto-Pay.
 * - Not set up: the lease asks for it and the tenant has not finished (or has not started).
 * - On: the tenant's bank authorization went through.
 * - Failed: the tenant tried and the bank authorization did not go through.
 */
export const landlordAutoPayStatus = (lease: IAutoPayLease): StatusInfo => {
  if (lease.policies?.autoPaymentSetup !== true) return { label: 'Auto-pay off', tone: 'neutral' };

  const setup = autoPaySetupStatus(lease.autoDebitSetup?.status);
  if (setup.tone === 'success') return { label: 'Auto-pay on', tone: 'success' };
  if (setup.tone === 'error') return { label: 'Auto-pay failed', tone: 'error' };
  return { label: 'Auto-pay not set up', tone: 'warning' };
};

/**
 * The same as landlordAutoPayStatus without the word "Auto-pay", for places already labelled
 * Auto-pay (the lease header's facts, the Overview's Lease items).
 */
export const autoPayShortStatus = (lease: IAutoPayLease): StatusInfo => {
  const { label, tone } = landlordAutoPayStatus(lease);
  const short = label.replace(/^Auto-pay /, '');
  return { label: short.charAt(0).toUpperCase() + short.slice(1), tone };
};

/**
 * Whether Auto-Pay is part of this lease at all: the feature is on, the lease asks for it, and
 * the landlord can receive the money (their payout account is complete). Until all three hold,
 * neither the tenant nor the landlord is shown anything about it.
 */
export const autoPayApplies = (input: {
  autoDebitEnabled?: boolean;
  ownerPayoutsComplete: boolean;
  lease: IAutoPayLease;
}): boolean =>
  input.autoDebitEnabled === true &&
  input.ownerPayoutsComplete &&
  input.lease.policies?.autoPaymentSetup === true;

/**
 * The bills Auto-Pay draws: rent, parking, and pet/smoking fees the lease sets as monthly, owed to
 * the landlord. Deposits, one-off fees and other bills are paid by hand.
 */
export const isAutoPayBill = (
  bill: Pick<IBill, 'type' | 'creditorId'>,
  lease?: IAutoPayLease,
): boolean => {
  if (!lease || bill.creditorId !== lease.ownerId) return false;
  switch (bill.type) {
    case BillType.RENT:
    case BillType.PARKING_FEE:
      return true;
    case BillType.PET_FEE:
      return lease.fees?.petFeeFrequency === FeePaymentFrequency.MONTHLY;
    case BillType.SMOKING_FEE:
      return lease.fees?.smokingFeeFrequency === FeePaymentFrequency.MONTHLY;
    default:
      return false;
  }
};

/** The monthly fees Auto-Pay draws with rent (the same rule as isAutoPayBill), for display. */
export const monthlyAutoPayFees = (lease: IAutoPayLease): { label: string; amount: number }[] => {
  const fees = lease.fees;
  const items = [
    { label: 'Parking', amount: Number(fees?.parkingFee ?? 0), monthly: true },
    {
      label: 'Pet fee',
      amount: Number(fees?.petFee ?? 0),
      monthly: fees?.petFeeFrequency === FeePaymentFrequency.MONTHLY,
    },
    {
      label: 'Smoking fee',
      amount: Number(fees?.smokingFee ?? 0),
      monthly: fees?.smokingFeeFrequency === FeePaymentFrequency.MONTHLY,
    },
  ];
  return items
    .filter((f) => f.monthly && f.amount > 0)
    .map(({ label, amount }) => ({ label, amount }));
};

/**
 * Whether this payer may pay by bank on this lease: its PAD is complete and belongs to them. A
 * lease's PAD is the tenant's who set it up, so only they pay by bank.
 */
export const payerOwnsPAD = (
  lease: IAutoPayLease | undefined,
  payerStripeCustomerId: string | undefined,
): boolean => {
  const padCustomerId = lease?.autoDebitSetup?.stripe?.customerId;
  return (
    lease?.autoDebitSetup?.status === AutoDebitSetupStatus.COMPLETED &&
    !!padCustomerId &&
    payerStripeCustomerId === padCustomerId
  );
};
