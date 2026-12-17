import { Vendors } from '../enums/bankAccount';
import { ServiceFeeRule, TransactionStatus, TrxLogType } from '../enums/wallet';
import { IAddress } from '../interfaces/address';
import { BillStatus, BillType, IdBill } from '../interfaces/bill';
import { IdLeaseAgreement } from '../interfaces/lease';
import { IProfile } from '../interfaces/user';
import { IDTransactionLog, IServiceFeeCalculation } from '../interfaces/wallet';
import { StatusInfo } from './autoPay';
import { formatCurrency, formatShortDate } from './leaseDetails';

/**
 * How transactions read to the people in them, shared by the web app and the mobile app: the
 * titles, explanations and details shown in Transaction History, its details view and the
 * dashboard. Everything is worked out from what the viewer can read (the transaction log, its bill
 * and lease, and the people involved) and reads from the viewer's side.
 */

const BILL_TYPE_LABELS: Record<BillType, string> = {
  [BillType.RENT]: 'Rent',
  [BillType.SERVICE]: 'Service',
  [BillType.PET_FEE]: 'Pet fee',
  [BillType.NSF_FEE]: 'NSF fee',
  [BillType.OTHER_FEE]: 'Bill',
  [BillType.MOVE_IN_FEE]: 'Move-in fee',
  [BillType.MOVE_OUT_FEE]: 'Move-out fee',
  [BillType.PARKING_FEE]: 'Parking fee',
  [BillType.SMOKING_FEE]: 'Smoking fee',
  [BillType.KEY_DEPOSIT]: 'Key deposit',
  [BillType.SECURITY_DEPOSIT]: 'Security deposit',
};

/**
 * What a bill is for, in sentence case ("Rent", "Move-in fee"). A requested payment (OTHER_FEE)
 * is described by the note its requester wrote, when there is one.
 */
export const billTypeLabel = (type: BillType, note?: string): string => {
  if (type === BillType.OTHER_FEE && note?.trim()) return note.trim();
  return BILL_TYPE_LABELS[type] ?? 'Bill';
};

/** Longest note that still reads as a title ("Replacement parking fob"). */
export const BILL_TITLE_NOTE_MAX = 32;

/**
 * What a bill is for, short enough for a transaction title: a requested payment's note when it is
 * one short line, otherwise its type ("Bill"). A longer note is shown in full in the details.
 */
export const billTitleLabel = (type: BillType, note?: string): string => {
  const text = note?.trim();
  if (type === BillType.OTHER_FEE && text && text.length <= BILL_TITLE_NOTE_MAX && !/\n/.test(text)) {
    return text;
  }
  return BILL_TYPE_LABELS[type] ?? 'Bill';
};

/** A bill note too long for the title, shown on its own row in the details. */
const longBillNote = (bill: IdBill) => {
  const text = bill.note?.trim();
  return text && billTitleLabel(bill.type, bill.note) !== text ? text : undefined;
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  EFT: 'Pay By Bank',
  INTERAC: 'Interac e-Transfer',
  CREDITCARD: 'Credit card',
};

export const paymentMethodLabel = (method?: string): string | undefined =>
  method ? PAYMENT_METHOD_LABELS[method] ?? method : undefined;

/** Realhaus's own wallets (fees, payouts) have ids starting RH_WID_. */
export const isSystemWallet = (walletId: string): boolean => walletId.startsWith('RH_WID_');

const streetAddress = (address: IAddress) =>
  address.unit ? `${address.unit} - ${address.streetAddress}` : address.streetAddress;

const formatAddress = (address: IAddress) =>
  `${streetAddress(address)}, ${address.city}, ${address.province} ${address.postalCode}, ${address.country}`;

/** A transaction log with what it refers to, as far as it could be loaded. */
export type Activity = {
  trx: IDTransactionLog;
  bill?: IdBill;
  lease?: IdLeaseAgreement;
  counterparty?: IProfile; // who paid the viewer, or whom the viewer paid
};

export enum TransactionKind {
  SERVICE_FEE = 'SERVICE_FEE',
  TRANSACTION_FEE = 'TRANSACTION_FEE',
  BILL_PAYMENT_RECEIVED = 'BILL_PAYMENT_RECEIVED',
  BILL_PAYMENT_SENT = 'BILL_PAYMENT_SENT',
  CREDIT_REPORT_SEATS = 'CREDIT_REPORT_SEATS',
  PAYOUT = 'PAYOUT',
  REFUND = 'REFUND',
  TRANSFER_RECEIVED = 'TRANSFER_RECEIVED',
  TRANSFER_SENT = 'TRANSFER_SENT',
  OTHER = 'OTHER',
}

export type Direction = 'in' | 'out';

export interface TransactionDescription {
  kind: TransactionKind;
  title: string;
  subtitle?: string;
  direction: Direction;
  amount: number; // what moved for the viewer, never negative
  status: StatusInfo;
  paidOutsideRealhaus: boolean;
}

/** Transactions related to the one being shown, loaded for its details. */
export interface RelatedTransactions {
  payment?: Activity; // the payment a service fee was withheld from, or a refund refunds
  serviceFee?: IDTransactionLog; // the service fee charged on a rent payment received
  transactionFee?: IDTransactionLog; // the transaction fee charged on a non-rent payment received
  payout?: IDTransactionLog; // the payout a service fee for rent paid outside Realhaus came out of
  fees?: Activity[]; // the fees deducted from a payout
  billParty?: IProfile; // the other person on the bill: the tenant, for a service or transaction fee
}

/** Where a details row leads. An app that has no screen for a kind shows the row without a link. */
export type DetailLink =
  | { kind: 'lease'; leaseId: string; isOwner: boolean }
  | { kind: 'transaction'; activity: Activity };

export interface TransactionDetailRow {
  label: string;
  value: string;
  link?: DetailLink;
}

const PCOMMERCE = 'PCOMMERCE';

/** How a payout reaches the user, by the vendor that paid it out. */
const PAYOUT_METHODS: Record<string, { title: string; how: string; row: [string, string] }> = {
  [Vendors.STRIPE]: {
    title: 'Payout to your bank account',
    how: 'to your bank account',
    row: ['Paid out to', 'Your bank account'],
  },
  [PCOMMERCE]: {
    title: 'Payout by Interac e-Transfer',
    how: 'by Interac e-Transfer',
    row: ['Paid out by', 'Interac e-Transfer'],
  },
};

export const formatSignedAmount = (amount: number, direction: Direction): string =>
  `${direction === 'in' ? '+' : '−'}${formatCurrency(Math.abs(amount))}`;

const formatPercent = (fraction: number) => `${Number((fraction * 100).toFixed(2))}%`;

const personName = (profile?: IProfile) => {
  const name = [profile?.firstname, profile?.lastname].filter(Boolean).join(' ').trim();
  return name || undefined;
};

const joinParts = (...parts: (string | false | undefined)[]) =>
  parts.filter((p): p is string => !!p).join(' · ') || undefined;

export const transactionStatus = (status: TransactionStatus): StatusInfo => {
  switch (status) {
    case TransactionStatus.SUCCESS:
      return { label: 'Completed', tone: 'success' };
    case TransactionStatus.FAILED:
      return { label: 'Failed', tone: 'error' };
    default:
      return { label: 'In progress', tone: 'warning' };
  }
};

/** The landlord's transaction fee on a non-rent bill, as the server records it. */
export const isTransactionFeeLog = (trx: IDTransactionLog): boolean =>
  trx.type === TrxLogType.TRANSFER && trx.meta?.feeKind === 'TRANSACTION';

/** How a landlord's transaction fee was worked out (meta.transactionFee, recorded when charged). */
export interface ITransactionFeeCalculation {
  amount: number;
  basis: number;
  method?: string;
  percent?: number;
  fixed?: number;
  minimum?: number;
  maximum?: number;
}

/** How a transaction fee was worked out, e.g. "1.2% of $100.00 by bank, at least $2.00, at most $5.00". */
export const transactionFeeCalculationText = (calculation?: ITransactionFeeCalculation) => {
  if (!calculation || calculation.basis === undefined) return undefined;
  const method =
    calculation.method === 'INTERAC'
      ? 'by Interac e-Transfer'
      : calculation.method === 'EFT'
        ? 'by bank'
        : undefined;
  const rate = [
    calculation.percent ? `${formatPercent(calculation.percent)} of ${formatCurrency(calculation.basis)}` : undefined,
    calculation.fixed ? `${calculation.percent ? 'plus ' : ''}${formatCurrency(calculation.fixed)}` : undefined,
  ]
    .filter(Boolean)
    .join(' ');
  return joinParts(
    [rate || formatCurrency(calculation.amount), method].filter(Boolean).join(' '),
    calculation.minimum ? `at least ${formatCurrency(calculation.minimum)}` : undefined,
    calculation.maximum ? `at most ${formatCurrency(calculation.maximum)}` : undefined,
  )?.replace(/ · /g, ', ');
};

export const getTransactionKind = (trx: IDTransactionLog, viewerId: string): TransactionKind => {
  const isSender = trx.senderId === viewerId;
  const isReceiver = trx.receiverId === viewerId;

  switch (trx.type) {
    case TrxLogType.WITHDRAW:
      return TransactionKind.PAYOUT;
    case TrxLogType.REFUND:
      return TransactionKind.REFUND;
    case TrxLogType.PAYMENT:
      if (trx.meta?.creditReportSeatId) return TransactionKind.CREDIT_REPORT_SEATS;
      if (isReceiver) return TransactionKind.BILL_PAYMENT_RECEIVED;
      if (isSender) return TransactionKind.BILL_PAYMENT_SENT;
      return TransactionKind.OTHER;
    case TrxLogType.TRANSFER:
      // The landlord's transaction fee on a non-rent bill; only the landlord can read it.
      if (isSender && isTransactionFeeLog(trx)) return TransactionKind.TRANSACTION_FEE;
      // The only other transfer a user makes to Realhaus is the landlord's service fee on rent.
      if (isSender && isSystemWallet(trx.receiverId)) return TransactionKind.SERVICE_FEE;
      if (isReceiver) return TransactionKind.TRANSFER_RECEIVED;
      if (isSender) return TransactionKind.TRANSFER_SENT;
      return TransactionKind.OTHER;
    default:
      return TransactionKind.OTHER;
  }
};

/**
 * A service fee for rent paid outside Realhaus: it has a bill but no payment. This is the rule the
 * payout job uses to net it; meta.offPlatform is only set on fees charged since October 2026.
 */
export const isOffPlatformServiceFee = (trx: IDTransactionLog): boolean =>
  trx.meta?.offPlatform === true || (!trx.meta?.trxLogRef && !!trx.meta?.billId);

/** Service fees charged before January 2025 were not linked to their rent bill. */
const isUnlinkedServiceFee = (trx: IDTransactionLog) => !trx.meta?.billId;

/** What a received payment adds to the viewer's balance: the bill, without the payer's fee. */
const receivedAmount = (trx: IDTransactionLog) => trx.amount - (trx.meta?.trxfees ?? 0);

export const serviceFeeCalculationText = (calculation?: IServiceFeeCalculation) => {
  if (!calculation) return undefined;
  if (calculation.rule === ServiceFeeRule.PERCENT && calculation.percent !== undefined) {
    return `${formatPercent(calculation.percent)} of ${formatCurrency(
      calculation.basis,
    )} rent, as rent is over ${formatCurrency(calculation.flatFeeLimit)}`;
  }
  return `${formatCurrency(
    calculation.flatFee ?? calculation.amount,
  )} flat fee for rent up to ${formatCurrency(calculation.flatFeeLimit)}`;
};

export const describeTransaction = (activity: Activity, viewerId: string): TransactionDescription => {
  const { trx, bill, lease, counterparty } = activity;
  const kind = getTransactionKind(trx, viewerId);
  const status = transactionStatus(trx.status);
  const name = personName(counterparty);
  const billLabel = bill ? billTitleLabel(bill.type, bill.note) : 'Bill';
  const street = lease?.listingInfo?.address ? streetAddress(lease.listingInfo.address) || undefined : undefined;
  const due = bill ? `Due ${formatShortDate(bill.dueDate)}` : undefined;
  const base = { kind, status, paidOutsideRealhaus: false };

  switch (kind) {
    case TransactionKind.SERVICE_FEE: {
      const paidOutsideRealhaus = isOffPlatformServiceFee(trx);
      return {
        ...base,
        title: 'Service fee for rent',
        subtitle: joinParts(
          street,
          bill && `Rent due ${formatShortDate(bill.dueDate)}`,
          paidOutsideRealhaus && 'Paid outside Realhaus',
        ),
        direction: 'out',
        amount: trx.amount,
        paidOutsideRealhaus,
      };
    }
    case TransactionKind.TRANSACTION_FEE:
      return {
        ...base,
        title: bill ? `Transaction fee for ${billLabel.toLowerCase()}` : trx.narration || 'Transaction fee',
        subtitle: joinParts(street, due),
        direction: 'out',
        amount: trx.amount,
      };
    case TransactionKind.BILL_PAYMENT_RECEIVED:
      return {
        ...base,
        title: name ? `${billLabel} from ${name}` : `${billLabel} received`,
        subtitle: joinParts(street, due),
        direction: 'in',
        amount: receivedAmount(trx),
      };
    case TransactionKind.BILL_PAYMENT_SENT:
      return {
        ...base,
        title: name ? `${billLabel} payment to ${name}` : `${billLabel} payment`,
        subtitle: joinParts(street, due),
        direction: 'out',
        amount: trx.amount,
      };
    case TransactionKind.CREDIT_REPORT_SEATS: {
      const seats = trx.meta?.numberOfSeats;
      return {
        ...base,
        title: seats ? `Credit report seats (${seats})` : 'Credit report seats',
        direction: 'out',
        amount: trx.amount,
      };
    }
    case TransactionKind.PAYOUT: {
      const fees = Number(trx.meta?.offPlatformFeeTotal ?? 0);
      return {
        ...base,
        title: PAYOUT_METHODS[trx.source]?.title ?? 'Payout',
        subtitle: fees > 0 ? `${formatCurrency(fees)} in service fees deducted` : undefined,
        direction: 'out',
        amount: trx.amount,
      };
    }
    case TransactionKind.REFUND:
      return {
        ...base,
        title: /transaction fee/i.test(trx.narration ?? '') ? 'Transaction fee returned' : 'Refund',
        direction: trx.receiverId === viewerId ? 'in' : 'out',
        amount: trx.amount,
      };
    case TransactionKind.TRANSFER_RECEIVED:
      return {
        ...base,
        title: name ? `Money from ${name}` : 'Money received',
        direction: 'in',
        amount: trx.amount,
      };
    case TransactionKind.TRANSFER_SENT:
      return {
        ...base,
        title: name ? `Money sent to ${name}` : 'Money sent',
        direction: 'out',
        amount: trx.amount,
      };
    default:
      return {
        ...base,
        title: trx.narration || 'Transaction',
        direction: trx.receiverId === viewerId ? 'in' : 'out',
        amount: trx.amount,
      };
  }
};

/** A short explanation of the transaction, in plain words, for its details. */
export const explainTransaction = (
  activity: Activity,
  related: RelatedTransactions,
  viewerId: string,
): string | undefined => {
  const { trx } = activity;
  const failed = trx.status === TransactionStatus.FAILED;
  const inProgress = !failed && trx.status !== TransactionStatus.SUCCESS;

  switch (getTransactionKind(trx, viewerId)) {
    case TransactionKind.SERVICE_FEE:
      if (isUnlinkedServiceFee(trx)) {
        return "Realhaus's service fee on rent. It was charged before Realhaus linked fees to their rent bill, so the bill can't be shown.";
      }
      if (isOffPlatformServiceFee(trx)) {
        return `You marked this rent as paid outside Realhaus. The service fee applies to rent on leases created on Realhaus, however the rent is paid, so Realhaus ${
          related.payout ? 'took it from your payout' : 'deducts it from your next payout'
        }.`;
      }
      return "Realhaus's service fee on this rent payment. It was taken out of the payment before it was paid out to you.";
    case TransactionKind.TRANSACTION_FEE:
      return "Realhaus's transaction fee on this bill. It is taken from your payout once the payment completes, and returned to you if the payment is refunded in full.";
    case TransactionKind.BILL_PAYMENT_RECEIVED:
      return `Paid to you through Realhaus.${
        related.serviceFee ? " Realhaus's service fee is taken out of it before it is paid out to you." : ''
      }${
        related.transactionFee ? " Realhaus's transaction fee is taken out of it before it is paid out to you." : ''
      }`;
    case TransactionKind.BILL_PAYMENT_SENT:
      if (failed) return "This payment didn't go through, so the bill is still unpaid.";
      if (inProgress) {
        return 'You paid this bill through Realhaus. The payment provider is still confirming it (bank payments can take a few business days), and the bill shows In Progress until then.';
      }
      return 'You paid this bill through Realhaus.';
    case TransactionKind.CREDIT_REPORT_SEATS:
      return "You bought credit report seats, used to request applicants' credit reports.";
    case TransactionKind.PAYOUT: {
      const how = PAYOUT_METHODS[trx.source]?.how ?? 'to you';
      const fees = Number(trx.meta?.offPlatformFeeTotal ?? 0);
      const feeNote =
        fees > 0
          ? ` It was reduced by ${formatCurrency(fees)} in service fees for rent marked paid outside Realhaus.`
          : '';
      if (failed) return 'This payout failed, so the amount went back to your balance.';
      if (inProgress) return `Realhaus is paying out your balance ${how}.${feeNote}`;
      return `Realhaus paid out your balance ${how}.${feeNote}`;
    }
    case TransactionKind.REFUND:
      if (activity.trx.receiverId === viewerId && related.payment?.trx.meta?.landlordTransactionFee) {
        return 'A refund of a payment made through Realhaus. The transaction fee charged on that payment was returned to you.';
      }
      return 'A refund of a payment made through Realhaus.';
    case TransactionKind.TRANSFER_RECEIVED:
    case TransactionKind.TRANSFER_SENT:
      return 'Money moved between Realhaus balances.';
    default:
      return undefined;
  }
};

/** The bill's status as the Bills tab names it. */
const billStatusLabel = (bill: IdBill) => {
  switch (bill.status) {
    case BillStatus.PAID:
      return 'Paid';
    case BillStatus.CANCELED:
      return 'Canceled';
    default:
      return bill.dueDate < Date.now() ? 'Overdue' : 'Unpaid';
  }
};

const billValue = (bill: IdBill) =>
  joinParts(
    billTitleLabel(bill.type, bill.note),
    formatCurrency(bill.amount),
    `due ${formatShortDate(bill.dueDate)}`,
    billStatusLabel(bill),
  ) ?? '';

/** The details shown for a transaction, row by row; rows that don't apply are left out. */
export const transactionDetailRows = (
  activity: Activity,
  related: RelatedTransactions,
  viewerId: string,
): TransactionDetailRow[] => {
  const { trx, bill, lease, counterparty } = activity;
  const kind = getTransactionKind(trx, viewerId);
  const rows: TransactionDetailRow[] = [];
  const add = (label: string, value: string | undefined, link?: DetailLink) => {
    if (value) rows.push({ label, value, link });
  };

  const leaseLink: DetailLink | undefined = lease
    ? { kind: 'lease', leaseId: lease.id, isOwner: lease.ownerId === viewerId }
    : undefined;
  if (lease?.listingInfo?.address) add('Property', formatAddress(lease.listingInfo.address));
  if (bill) {
    add(kind === TransactionKind.SERVICE_FEE ? 'Rent bill' : 'Bill', billValue(bill), leaseLink);
    add('Note', longBillNote(bill));
  }

  switch (kind) {
    case TransactionKind.SERVICE_FEE: {
      add('Tenant', personName(related.billParty));
      if (isOffPlatformServiceFee(trx) && !isUnlinkedServiceFee(trx)) {
        add('How the rent was paid', 'Outside Realhaus (marked paid by you)');
      } else if (related.payment) {
        const payment = related.payment.trx;
        add('How the rent was paid', paymentMethodLabel(payment.meta?.paymentMethod) ?? 'Through Realhaus');
        add(
          'Taken from',
          `${personName(related.payment.counterparty) ?? 'The'}${
            related.payment.counterparty ? "'s" : ''
          } payment of ${formatCurrency(receivedAmount(payment))} on ${formatShortDate(payment.timestamp)}`,
          { kind: 'transaction', activity: related.payment },
        );
      }
      const calculation = serviceFeeCalculationText(trx.meta?.serviceFee);
      add(
        'Fee',
        calculation ?? (bill ? `${formatCurrency(trx.amount)} on rent of ${formatCurrency(bill.amount)}` : undefined),
      );
      if (isOffPlatformServiceFee(trx) && !isUnlinkedServiceFee(trx)) {
        const payout = related.payout;
        if (payout) {
          const payoutStatus =
            payout.status === TransactionStatus.SUCCESS
              ? ''
              : ` (${transactionStatus(payout.status).label.toLowerCase()})`;
          add(
            'Collected',
            `From your payout of ${formatCurrency(payout.amount)} on ${formatShortDate(payout.timestamp)}${payoutStatus}`,
            { kind: 'transaction', activity: { trx: payout } },
          );
        } else {
          add('Collected', 'Not yet. Realhaus deducts it from your next payout');
        }
      }
      break;
    }
    case TransactionKind.TRANSACTION_FEE: {
      add('Tenant', personName(related.billParty));
      if (related.payment) {
        const payment = related.payment.trx;
        add('How the bill was paid', paymentMethodLabel(payment.meta?.paymentMethod) ?? 'Through Realhaus');
        add(
          'Taken from',
          `${personName(related.payment.counterparty) ?? 'The'}${
            related.payment.counterparty ? "'s" : ''
          } payment of ${formatCurrency(receivedAmount(payment))} on ${formatShortDate(payment.timestamp)}`,
          { kind: 'transaction', activity: related.payment },
        );
      }
      add(
        'Fee',
        transactionFeeCalculationText(trx.meta?.transactionFee) ??
          (bill ? `${formatCurrency(trx.amount)} on a bill of ${formatCurrency(bill.amount)}` : undefined),
      );
      break;
    }
    case TransactionKind.BILL_PAYMENT_RECEIVED: {
      add('Paid by', personName(counterparty));
      add('Payment method', paymentMethodLabel(trx.meta?.paymentMethod));
      add('Amount', formatCurrency(receivedAmount(trx)));
      if (related.serviceFee) {
        add('Service fee', `−${formatCurrency(related.serviceFee.amount)}`, {
          kind: 'transaction',
          activity: { trx: related.serviceFee, bill, lease },
        });
        add('You receive', formatCurrency(receivedAmount(trx) - related.serviceFee.amount));
      }
      if (related.transactionFee) {
        add('Transaction fee', `−${formatCurrency(related.transactionFee.amount)}`, {
          kind: 'transaction',
          activity: { trx: related.transactionFee, bill, lease },
        });
        add('You receive', formatCurrency(receivedAmount(trx) - related.transactionFee.amount));
      }
      break;
    }
    case TransactionKind.BILL_PAYMENT_SENT: {
      const fee = Number(trx.meta?.trxfees ?? 0);
      add('Paid to', personName(counterparty));
      add('Payment method', paymentMethodLabel(trx.meta?.paymentMethod));
      add('Bill amount', formatCurrency(trx.amount - fee));
      // A card payment's fee is the credit card surcharge (meta.cardSurcharge).
      if (fee > 0) {
        add(trx.meta?.cardSurcharge ? 'Credit card surcharge' : 'Transaction fee', formatCurrency(fee));
      }
      add('Total charged', formatCurrency(trx.amount));
      break;
    }
    case TransactionKind.CREDIT_REPORT_SEATS: {
      const fee = Number(trx.meta?.trxfees ?? 0);
      add('Seats', trx.meta?.numberOfSeats ? `${trx.meta.numberOfSeats}` : undefined);
      add('Payment method', paymentMethodLabel(trx.meta?.paymentMethod));
      if (fee > 0) add('Transaction fee', formatCurrency(fee));
      add('Total charged', formatCurrency(trx.amount));
      break;
    }
    case TransactionKind.PAYOUT: {
      const fees = Number(trx.meta?.offPlatformFeeTotal ?? 0);
      const method = PAYOUT_METHODS[trx.source];
      if (method) add(...method.row);
      if (fees > 0) add('Service fees deducted', formatCurrency(fees));
      (related.fees ?? []).forEach((fee) =>
        add(
          isTransactionFeeLog(fee.trx) ? 'Transaction fee' : 'Service fee',
          joinParts(formatCurrency(fee.trx.amount), describeTransaction(fee, viewerId).subtitle) ??
            formatCurrency(fee.trx.amount),
          { kind: 'transaction', activity: fee },
        ),
      );
      break;
    }
    case TransactionKind.REFUND:
      if (related.payment) {
        add(
          'Refund of',
          `Payment of ${formatCurrency(related.payment.trx.amount)} on ${formatShortDate(related.payment.trx.timestamp)}`,
          { kind: 'transaction', activity: related.payment },
        );
      }
      break;
    case TransactionKind.TRANSFER_RECEIVED:
      add('From', personName(counterparty));
      break;
    case TransactionKind.TRANSFER_SENT:
      add('To', personName(counterparty));
      break;
  }

  add('Reference', trx.id);
  return rows;
};
