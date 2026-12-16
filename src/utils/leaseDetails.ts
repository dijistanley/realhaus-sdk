import {
  AddedLeaseAgreementDocument,
  AutoDebitSetupStatus,
  LeaseAgreementStatus,
  LeaseEndAction,
  LeaseTerminationReason,
  RentDueDay,
} from '../enums/lease';
import { TransactionStatus } from '../enums/wallet';
import { Vendors } from '../enums/bankAccount';
import { BillStatus, BillType, IBill } from '../interfaces/bill';
import { ITransactionLog } from '../interfaces/wallet';
import { ILeaseReviewTermView } from '../interfaces/rating';
import { StatusInfo, StatusTone } from './autoPay';

/**
 * Lease details rules shared by the web app's lease drawer and the mobile app's lease screen: the
 * header facts, the Overview's attention list, and the Bills summary. Pure functions with no
 * dependencies, so both apps word and count things the same way.
 */

// ---------------------------------------------------------------------------------------------
// Formatting: Realhaus is Canadian dollars only, and dates read "Dec 1, 2026" on every screen.

/** Number('') and Number(null) are 0, Number(undefined) is NaN: all of them read as no amount. */
export const toAmount = (amount: unknown): number => {
  const value = typeof amount === 'string' ? Number(amount.trim() || NaN) : Number(amount);
  return isFinite(value) ? value : 0;
};

const cad = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });

/** "$1,850.00": the Canadian format, two decimals, no "CAD". Anything not a number reads $0.00. */
export const formatCurrency = (amount: number | string | null | undefined): string =>
  cad.format(toAmount(amount));

const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** "Dec 1, 2026". */
export const formatShortDate = (date: number | Date): string => shortDate.format(date);

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTES_IN_DAY = 60 * 24;
const MINUTES_IN_MONTH = MINUTES_IN_DAY * 30;
const MINUTES_IN_YEAR = MINUTES_IN_DAY * 365;

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/**
 * The distance between two times in one unit, rounded: "13 days", "11 months", "1 year". Worded
 * and rounded as date-fns's formatDistanceStrict (which the web app used before this was shared),
 * with days, months and years measured across daylight saving changes.
 */
export const formatDistance = (a: number, b: number): string => {
  const [left, right] = a < b ? [a, b] : [b, a];
  const ms = right - left;
  const minutes = ms / 60_000;
  const offset =
    (new Date(right).getTimezoneOffset() - new Date(left).getTimezoneOffset()) * 60_000;
  const normalized = (ms - offset) / 60_000;
  if (minutes < 1) return count(Math.round(ms / 1000), 'second');
  if (minutes < 60) return count(Math.round(minutes), 'minute');
  if (minutes < MINUTES_IN_DAY) return count(Math.round(minutes / 60), 'hour');
  if (normalized < MINUTES_IN_MONTH) return count(Math.round(normalized / MINUTES_IN_DAY), 'day');
  if (normalized < MINUTES_IN_YEAR) {
    const months = Math.round(normalized / MINUTES_IN_MONTH);
    return months === 12 ? count(1, 'year') : count(months, 'month');
  }
  return count(Math.round(normalized / MINUTES_IN_YEAR), 'year');
};

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

// ---------------------------------------------------------------------------------------------
// Statuses

/** The parts of a lease its status reads. */
export interface ILeaseStatusInput {
  status: LeaseAgreementStatus;
  moveinDate: number;
  moveoutDate: number;
}

/**
 * A lease's status. `actionNeeded` is true when a signed lease still waits on something before it
 * can become active: Auto-Pay setup, a requested document or a deposit. `overdue` is true when a
 * bill on the lease is unpaid past its due date; it shows as Overdue.
 */
export const leaseStatus = (
  lease: ILeaseStatusInput,
  options: { actionNeeded?: boolean; overdue?: boolean; now?: number } = {},
): StatusInfo => {
  const now = options.now ?? Date.now();

  switch (lease.status) {
    case LeaseAgreementStatus.DRAFT:
      return { label: 'Draft', tone: 'neutral' };
    case LeaseAgreementStatus.PENDING_TENANT_SIGNATURE:
      return { label: 'Awaiting signature', tone: 'warning' };
    case LeaseAgreementStatus.CANCELLED:
      return { label: 'Cancelled', tone: 'neutral' };
    case LeaseAgreementStatus.TERMINATED:
      return { label: 'Ended', tone: 'neutral' };
    case LeaseAgreementStatus.SIGNED:
      // A signed lease past its end date is over, whether or not anyone ended it
      if (lease.moveoutDate <= now) return { label: 'Ended', tone: 'neutral' };
      // A bill on the lease is past due: that outranks "waiting", in both voices
      if (options.overdue) return { label: 'Overdue', tone: 'error' };
      if (options.actionNeeded) return { label: 'Action needed', tone: 'warning' };
      if (lease.moveinDate > now) return { label: 'Upcoming', tone: 'neutral' };
      return { label: 'Active', tone: 'success' };
    default:
      return { label: 'Unknown', tone: 'neutral' };
  }
};

/**
 * The lease's status in the lease details header. A lease that ended because it was transferred to
 * a new tenant says so, rather than just "Ended".
 */
export const leaseHeaderStatus = (
  lease: ILeaseStatusInput & { terminationReason?: LeaseTerminationReason },
  now?: number,
): StatusInfo =>
  lease.status === LeaseAgreementStatus.TERMINATED &&
  lease.terminationReason === LeaseTerminationReason.TRANSFERRED
    ? { label: 'Transferred', tone: 'neutral' }
    : leaseStatus(lease, { now });

/** The lease document's own status: a signed one reads "Signed" rather than "Active". */
export const leaseAgreementStatus = (lease: ILeaseStatusInput, now?: number): StatusInfo =>
  lease.status === LeaseAgreementStatus.SIGNED
    ? { label: 'Signed', tone: 'success' }
    : leaseStatus(lease, { now });

export const billStatus = (
  bill: { status: BillStatus; dueDate: number },
  paymentInProgress = false,
  now: number = Date.now(),
): StatusInfo => {
  switch (bill.status) {
    case BillStatus.PAID:
      return { label: 'Paid', tone: 'success' };
    case BillStatus.CANCELED:
      return { label: 'Cancelled', tone: 'neutral' };
    default:
      // A payment that has been started but not settled beats overdue: it is on its way
      if (paymentInProgress) return { label: 'In progress', tone: 'warning' };
      return bill.dueDate < now
        ? { label: 'Overdue', tone: 'error' }
        : { label: 'Unpaid', tone: 'warning' };
  }
};

/**
 * Stripe checkout sessions abandoned without payment leave the transaction log PENDING.
 * Treat such logs as stale after 1 hour so the tenant can retry.
 */
const STALE_CHECKOUT_MS = 60 * 60 * 1000;

const IN_PROGRESS_TRX_STATUSES = [
  TransactionStatus.PENDING,
  TransactionStatus.PROCESSING,
  TransactionStatus.PENDING_REALHAUS,
  TransactionStatus.PENDING_VENDOR,
  // The vendor has settled but the bill has not been marked PAID yet.
  TransactionStatus.SUCCESS,
];

/**
 * A bill's payment is "in progress" when the payer has paid but the payment vendor has not
 * settled it yet (e.g. PAD takes days, Interac waits for the e-Transfer), so the bill is still
 * PENDING.
 * - Stripe: an abandoned checkout is not in progress: it has no payment intent (`pi_`) yet and
 *   goes stale, and the server lets the tenant retry it.
 * - Interac (PCommerce) and other vendors: in progress until the vendor confirms or the payment
 *   fails, matching the server, which refuses a new payment for the bill until then.
 */
export const isBillPaymentInProgress = (
  bill: Pick<IBill, 'status' | 'trxLogRef'>,
  trx?: Pick<ITransactionLog, 'source' | 'status' | 'timestamp' | 'referenceId'>,
  now: number = Date.now(),
): boolean => {
  if (bill.status !== BillStatus.PENDING || !bill.trxLogRef || !trx) return false;
  if (IN_PROGRESS_TRX_STATUSES.indexOf(trx.status) === -1) return false;
  if (trx.source !== Vendors.STRIPE) return true;

  const isPaymentSubmitted = !!trx.referenceId && trx.referenceId.indexOf('pi_') === 0;
  return isPaymentSubmitted || now - trx.timestamp <= STALE_CHECKOUT_MS;
};

// ---------------------------------------------------------------------------------------------
// Header facts

/** How close to its end a lease has to be before it is flagged on the Overview. */
export const LEASE_ENDING_SOON_DAYS = 60;

/** "Due on the 1st", "Due end of month" or "Due on the 15th". */
export const rentDueText = (value?: RentDueDay | number | string): string => {
  if (!value || value === RentDueDay.FIRST_OF_MONTH) return 'Due on the 1st';
  if (value === RentDueDay.END_OF_MONTH) return 'Due end of month';
  const day = Number(value);
  if (!isFinite(day)) return 'Due monthly';
  const suffixes: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : suffixes[day % 10] ?? 'th';
  return `Due on the ${day}${suffix}`;
};

/** When rent is due, in the lease's own words: "first of month", "end of month" or "15 of month". */
export const rentDueDayText = (value?: RentDueDay | number): string => {
  if (!value || value === RentDueDay.FIRST_OF_MONTH) return 'first of month';
  if (value === RentDueDay.END_OF_MONTH) return 'end of month';
  return `${value} of month`;
};

/** A lease's address on one line: "4B 100 Main St, Calgary, AB". */
export const leaseAddressLine = (address?: {
  unit?: string;
  streetAddress?: string;
  city?: string;
  province?: string;
}): string => {
  if (!address) return '';
  const line1 = [address.unit, address.streetAddress].filter(Boolean).join(' ');
  return [line1, address.city, address.province].filter(Boolean).join(', ');
};

/** What happens when the lease reaches its end date, in a few words. */
export const leaseEndActionText = (action?: LeaseEndAction): string | undefined => {
  switch (action) {
    case LeaseEndAction.RENEW_MONTHLY:
      return 'Then month to month';
    case LeaseEndAction.TERMINATE:
      return 'Ends on the end date';
    default:
      return undefined;
  }
};

/** The Overview's "After it ends" line. */
export const leaseEndActionLabel = (action: LeaseEndAction | undefined, isLandlord: boolean) =>
  action === LeaseEndAction.RENEW_MONTHLY
    ? 'Continues month to month'
    : action === LeaseEndAction.TERMINATE
      ? 'Ends on the end date'
      : isLandlord
        ? 'Not set'
        : 'Ask your landlord';

export interface ILeaseTimingInput extends ILeaseStatusInput {
  leaseEndAction?: LeaseEndAction;
}

const startOfDay = (time: number) => {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date;
};

/** The second line under the lease dates: how far along the lease is. */
export const leaseTimingText = (lease: ILeaseTimingInput, now: number = Date.now()): string => {
  if (lease.status === LeaseAgreementStatus.TERMINATED) return 'Ended';
  if (lease.status === LeaseAgreementStatus.CANCELLED) return 'Cancelled';
  if (lease.moveinDate > now) return `Starts in ${formatDistance(lease.moveinDate, now)}`;
  if (lease.moveoutDate > now) return `${formatDistance(lease.moveoutDate, now)} left`;
  if (lease.leaseEndAction === LeaseEndAction.RENEW_MONTHLY) {
    const dayAfter = new Date(lease.moveoutDate);
    dayAfter.setDate(dayAfter.getDate() + 1);
    return `Month to month since ${formatShortDate(dayAfter)}`;
  }
  return 'Past its end date';
};

/** Whole days until a signed lease ends, or undefined when it isn't ending within the window. */
export const daysUntilLeaseEnds = (
  lease: ILeaseTimingInput,
  now: number = Date.now(),
  window: number = LEASE_ENDING_SOON_DAYS,
): number | undefined => {
  if (lease.status !== LeaseAgreementStatus.SIGNED) return undefined;
  if (lease.moveoutDate <= now || lease.moveinDate > now) return undefined;
  // calendar days, so a daylight saving change doesn't make a day of 23 or 25 hours
  const days = Math.round(
    (startOfDay(lease.moveoutDate).getTime() - startOfDay(now).getTime()) / DAY_MS,
  );
  return days <= window ? days : undefined;
};

// ---------------------------------------------------------------------------------------------
// Bills

/** One bill sorted into the buckets the Bills tab filters and totals by. */
export type BillCategory = 'unpaid' | 'overdue' | 'paid' | 'cancelled';

/**
 * Which bucket a bill falls in. A payment that has started but not settled is unpaid, never
 * overdue: it is on its way.
 */
export const billCategory = (
  bill: Pick<IBill, 'status' | 'dueDate'>,
  inProgress = false,
  now: number = Date.now(),
): BillCategory => {
  if (bill.status === BillStatus.PAID) return 'paid';
  if (bill.status === BillStatus.CANCELED) return 'cancelled';
  if (!inProgress && bill.dueDate < now) return 'overdue';
  return 'unpaid';
};

export interface IBillTotals {
  paid: { amount: number; count: number };
  /** Everything not yet paid, overdue included. */
  unpaid: { amount: number; count: number; nextDue?: number; nextDueAmount?: number };
  overdue: { amount: number; count: number };
  cancelled: { count: number };
}

export const summarizeBills = <
  T extends Pick<IBill, 'status' | 'dueDate' | 'amount'> & { id: string },
>(
  bills: T[],
  inProgressIds: Set<string> = new Set(),
  now: number = Date.now(),
): IBillTotals => {
  const totals: IBillTotals = {
    paid: { amount: 0, count: 0 },
    unpaid: { amount: 0, count: 0 },
    overdue: { amount: 0, count: 0 },
    cancelled: { count: 0 },
  };
  bills.forEach((bill) => {
    const category = billCategory(bill, inProgressIds.has(bill.id), now);
    const amount = Number(bill.amount) || 0;
    if (category === 'paid') {
      totals.paid.amount += amount;
      totals.paid.count += 1;
      return;
    }
    if (category === 'cancelled') {
      totals.cancelled.count += 1;
      return;
    }
    totals.unpaid.amount += amount;
    totals.unpaid.count += 1;
    if (category === 'overdue') {
      totals.overdue.amount += amount;
      totals.overdue.count += 1;
    } else if (totals.unpaid.nextDue === undefined || bill.dueDate < totals.unpaid.nextDue) {
      totals.unpaid.nextDue = bill.dueDate;
      totals.unpaid.nextDueAmount = amount;
    }
  });
  return totals;
};

export interface IBillYearGroup<T> {
  year: number;
  bills: T[];
  paidAmount: number;
}

/**
 * Settled bills (paid or cancelled) grouped by the year they were due, newest year first and
 * newest bill first inside each year.
 */
export const groupBillsByYear = <T extends Pick<IBill, 'status' | 'dueDate' | 'amount'>>(
  bills: T[],
): IBillYearGroup<T>[] => {
  const groups: { [year: number]: T[] } = {};
  bills.forEach((bill) => {
    const year = new Date(bill.dueDate).getFullYear();
    groups[year] = [...(groups[year] ?? []), bill];
  });
  return Object.keys(groups)
    .map(Number)
    .sort((a, b) => b - a)
    .map((year) => ({
      year,
      bills: [...groups[year]].sort((a, b) => b.dueDate - a.dueDate),
      paidAmount: groups[year]
        .filter((b) => b.status === BillStatus.PAID)
        .reduce((sum, b) => sum + (Number(b.amount) || 0), 0),
    }));
};

/** The security deposit the landlord holds, as the Bills summary states it. */
export const depositHeld = (
  bills: Pick<IBill, 'type' | 'status' | 'amount'>[],
  lease: { securityDepositAmount?: number; securityDepositCarriedFrom?: string },
): { amount: number; note: string } => {
  const deposit = bills.find((b) => b.type === BillType.SECURITY_DEPOSIT);
  if (deposit?.status === BillStatus.PAID) {
    return { amount: Number(deposit.amount) || 0, note: 'Paid' };
  }
  if (lease.securityDepositCarriedFrom) {
    return { amount: Number(lease.securityDepositAmount) || 0, note: 'Carried over on transfer' };
  }
  if (deposit && deposit.status !== BillStatus.CANCELED) return { amount: 0, note: 'Not paid yet' };
  return { amount: 0, note: 'No deposit on this lease' };
};

/** How far ahead an unpaid bill counts as due soon; later ones are only scheduled. */
export const DUE_SOON_DAYS = 31;

/** Unpaid bills split into those to deal with now (late, in progress or due soon) and later ones. */
export const splitOpenBills = <T extends Pick<IBill, 'dueDate'>>(
  openBills: T[],
  now: number = Date.now(),
  days: number = DUE_SOON_DAYS,
): { dueSoon: T[]; scheduled: T[] } => {
  const cutoff = now + days * DAY_MS;
  const sorted = [...openBills].sort((a, b) => a.dueDate - b.dueDate);
  return {
    dueSoon: sorted.filter((b) => b.dueDate <= cutoff),
    scheduled: sorted.filter((b) => b.dueDate > cutoff),
  };
};

// ---------------------------------------------------------------------------------------------
// Overview: what needs attention

/** What an attention item's button does; each app wires it to its own screen or dialog. */
export type LeaseAttentionAction =
  | 'viewLease'
  | 'bills'
  | 'setUpAutoPay'
  | 'documentRequests'
  | 'transfer'
  | 'renew';

export interface LeaseAttentionItem {
  key: string;
  /** error: wrong and late; warning: waiting on someone; info: worth knowing, nothing wrong yet */
  tone: StatusTone | 'info';
  title: string;
  detail?: string;
  action?: { label: string; kind: LeaseAttentionAction };
}

export interface ILeaseAttentionInput {
  lease: ILeaseTimingInput & { securityDepositCarriedFrom?: string };
  bills: (Pick<IBill, 'type' | 'status' | 'dueDate' | 'amount'> & { id: string })[];
  /** bills with a payment on its way */
  inProgressIds?: Set<string>;
  isLandlord: boolean;
  /** autoPayApplies(...) for this lease */
  autoPayApplies: boolean;
  autoPayStatus?: AutoDebitSetupStatus;
  /** the main tenant's first name, for the landlord's wording */
  tenantFirstName?: string;
  /** documents the landlord has asked for and the tenant hasn't uploaded */
  pendingRequestCount?: number;
  /** a lease transfer waiting on the viewer: its button label and the outgoing tenant's name */
  transfer?: { actionLabel: string; outgoingName: string };
  /** whether the viewer can renew here; without it the lease-ending item has no button */
  canRenew?: boolean;
  /** whether the app can show the documents the landlord asked for */
  canShowDocumentRequests?: boolean;
  now?: number;
}

/**
 * The Overview's checklist: what still needs doing, most urgent first, each with its action, and
 * what is done. Built only from what the lease and its bills say.
 */
export const leaseAttention = ({
  lease,
  bills,
  inProgressIds = new Set(),
  isLandlord,
  autoPayApplies,
  autoPayStatus,
  tenantFirstName = 'your tenant',
  pendingRequestCount = 0,
  transfer,
  canRenew = false,
  canShowDocumentRequests = true,
  now = Date.now(),
}: ILeaseAttentionInput): { attention: LeaseAttentionItem[]; done: string[] } => {
  const attention: LeaseAttentionItem[] = [];
  const done: string[] = [];

  if (lease.status === LeaseAgreementStatus.SIGNED) {
    done.push('Lease signed');
  } else if (lease.status !== LeaseAgreementStatus.TERMINATED) {
    attention.push({
      key: 'agreement',
      tone: 'warning',
      title: 'Lease not signed yet',
      detail: `Status: ${leaseAgreementStatus(lease, now).label}.`,
      action: { label: 'View lease', kind: 'viewLease' },
    });
  }

  const overdueBills = bills.filter(
    (bill) =>
      bill.type !== BillType.SECURITY_DEPOSIT &&
      billCategory(bill, inProgressIds.has(bill.id), now) === 'overdue',
  );
  if (overdueBills.length > 0) {
    const total = overdueBills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
    attention.push({
      key: 'overdue',
      tone: 'error',
      title: `${overdueBills.length} overdue ${plural(overdueBills.length, 'bill')}`,
      detail: `${formatCurrency(total)} is past its due date.`,
      action: { label: isLandlord ? 'View bills' : 'Pay bills', kind: 'bills' },
    });
  }

  const depositBill = bills.find((bill) => bill.type === BillType.SECURITY_DEPOSIT);
  if (depositBill) {
    const inProgress = inProgressIds.has(depositBill.id);
    const category = billCategory(depositBill, inProgress, now);
    if (category === 'paid') {
      done.push(`Deposit ${formatCurrency(depositBill.amount)} ${isLandlord ? 'received' : 'paid'}`);
    } else if (!inProgress && (category === 'overdue' || category === 'unpaid')) {
      attention.push({
        key: 'deposit',
        tone: category === 'overdue' ? 'error' : 'warning',
        title: isLandlord ? 'Security deposit not paid yet' : 'Pay your security deposit',
        detail: `${formatCurrency(depositBill.amount)} ${category === 'overdue' ? 'was' : 'is'} due ${formatShortDate(depositBill.dueDate)}.`,
        action: { label: isLandlord ? 'View bills' : 'Go to bills', kind: 'bills' },
      });
    }
  } else if (lease.securityDepositCarriedFrom) {
    done.push('Deposit carried over from the transfer');
  }

  if (autoPayApplies && autoPayStatus === AutoDebitSetupStatus.COMPLETED) {
    done.push('Auto-pay on');
  } else if (autoPayApplies) {
    const failed = autoPayStatus === AutoDebitSetupStatus.FAILED;
    attention.push(
      isLandlord
        ? {
            key: 'autopay',
            tone: failed ? 'error' : 'warning',
            title: failed ? 'Auto-pay setup failed' : 'Auto-pay not set up yet',
            detail: `This lease asks ${tenantFirstName} to pay rent by Auto-pay. You'll see it here once they finish.`,
          }
        : {
            key: 'autopay',
            tone: failed ? 'error' : 'warning',
            title: failed ? "Your Auto-pay setup didn't go through" : 'Set up Auto-pay',
            detail: 'This lease asks you to pay rent by pre-authorized debit from your bank.',
            action: { label: failed ? 'Try again' : 'Set up Auto-pay', kind: 'setUpAutoPay' },
          },
    );
  }

  if (pendingRequestCount > 0) {
    const documents = `${pendingRequestCount} ${plural(pendingRequestCount, 'document')}`;
    attention.push({
      key: 'documents',
      tone: 'warning',
      title: isLandlord
        ? `Waiting on ${tenantFirstName} for ${documents}`
        : `Your landlord asked for ${documents}`,
      action: canShowDocumentRequests
        ? { label: isLandlord ? 'View requests' : 'Upload', kind: 'documentRequests' }
        : undefined,
    });
  }

  if (transfer) {
    const reply = transfer.actionLabel === 'Review';
    attention.push({
      key: 'transfer',
      tone: 'warning',
      title: reply
        ? `${transfer.outgoingName} asked to transfer this lease`
        : 'Sign the lease transfer',
      detail: reply
        ? 'Review the request and approve or decline it.'
        : 'The transfer finishes once everyone has signed the assignment.',
      action: { label: transfer.actionLabel, kind: 'transfer' },
    });
  }

  const daysLeft = daysUntilLeaseEnds(lease, now);
  if (daysLeft !== undefined) {
    const ends = formatShortDate(lease.moveoutDate);
    const inDays = daysLeft === 0 ? 'today' : `in ${daysLeft} ${plural(daysLeft, 'day')}`;
    const monthToMonth = lease.leaseEndAction === LeaseEndAction.RENEW_MONTHLY;
    if (isLandlord) {
      attention.push({
        key: 'ending',
        tone: 'info',
        title: `Lease ends ${inDays}`,
        detail: monthToMonth
          ? `If you do nothing, it continues month to month after ${ends}.`
          : `It ends on ${ends}. Renew it if ${tenantFirstName} is staying.`,
        action: canRenew ? { label: 'Renew lease', kind: 'renew' } : undefined,
      });
    } else if (!monthToMonth) {
      attention.push({
        key: 'ending',
        tone: 'info',
        title: `Your lease ends ${inDays}`,
        detail: `It ends on ${ends} and does not continue month to month. Talk to your landlord if you want to stay.`,
      });
    }
  }

  return { attention, done };
};

// ---------------------------------------------------------------------------------------------
// Documents

/** The file's kind from its name or link, for the tile beside it: PDF, IMG, DOC or FILE. */
export const fileKind = (doc: { url?: string; title?: string }): string => {
  let name = (doc.url ?? '').split('?')[0];
  try {
    name = decodeURIComponent(name);
  } catch {
    // a link with a stray % keeps its raw name
  }
  name = name || doc.title || '';
  const ext = name.indexOf('.') >= 0 ? (name.split('.').pop() as string).toLowerCase() : '';
  if (ext === 'pdf') return 'PDF';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].indexOf(ext) >= 0) return 'IMG';
  if (['doc', 'docx', 'odt', 'rtf', 'txt'].indexOf(ext) >= 0) return 'DOC';
  return 'FILE';
};

/** What a file on the lease is: one the landlord added later, or part of the lease. */
export const leaseDocumentType = (doc: { tag?: AddedLeaseAgreementDocument }): string =>
  doc.tag === AddedLeaseAgreementDocument.ADDENDUM ? 'Added document' : 'Lease document';

// ---------------------------------------------------------------------------------------------
// Reviews

/**
 * Where one review stage (mid-lease feedback or end-of-lease reviews) stands for the viewer: the
 * stage itself, the other party's review and the viewer's own. `canWrite` is true when the
 * viewer can still write theirs (the stage is open for them and they haven't).
 */
export const reviewTermStatus = (
  view: ILeaseReviewTermView,
  canWrite: boolean,
  now: number = Date.now(),
): { stage: StatusInfo; theirs: StatusInfo; mine: StatusInfo } => ({
  stage: view.revealed
    ? { label: 'Shared', tone: 'success' }
    : view.dateDue > now
      ? { label: `Open until ${formatShortDate(view.dateDue)}`, tone: 'neutral' }
      : { label: 'Closed', tone: 'neutral' },
  theirs: view.theirs
    ? { label: 'Shared', tone: 'success' }
    : view.theyHaveReviewed
      ? { label: 'Submitted', tone: 'success' }
      : view.revealed
        ? { label: 'Not left', tone: 'neutral' }
        : { label: 'Not yet', tone: 'neutral' },
  mine: view.mine
    ? { label: 'Submitted', tone: 'success' }
    : canWrite
      ? { label: 'Waiting on you', tone: 'warning' }
      : view.revealed
        ? { label: 'Not left', tone: 'neutral' }
        : { label: 'Not open', tone: 'neutral' },
});
