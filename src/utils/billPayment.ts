import { IBill } from '../interfaces/bill';
import { IAutoPayLease, payerOwnsPAD } from './autoPay';
import { formatCurrency } from './leaseDetails';

/**
 * Bill payment rules shared by the web app and the mobile app: who may pay a bill, which methods
 * are offered, and the card surcharge wording the card networks require.
 */

/**
 * Whoever owes a bill pays it, in whichever mode they are in: a landlord returning a deposit owes
 * that bill. Otherwise Pay is for tenant mode, and never for the person the bill is owed to.
 */
export const canPayBill = (
  bill: Pick<IBill, 'debtorId' | 'creditorId'>,
  viewerId: string | undefined,
  tenantMode: boolean,
): boolean => {
  if (!!viewerId && viewerId === bill.debtorId) return true;
  if (!!viewerId && viewerId === bill.creditorId) return false;
  return tenantMode;
};

/** The LaunchDarkly flags that decide which methods a bill can be paid with. */
export interface IBillPaymentFlags {
  /** `payment-vendors-list`: the vendor behind each method, keyed EFT, INTERAC, CREDITCARD */
  paymentVendorsList?: Record<string, string | undefined>;
  /** `auto-debit-enabled` */
  autoDebitEnabled?: boolean;
  /** `payment-option-bank-enabled` */
  paymentOptionBankEnabled?: boolean;
  /** `payment-option-cc-enabled` */
  paymentOptionCcEnabled?: boolean;
  /** `payment-option-interac-enabled` */
  paymentOptionInteracEnabled?: boolean;
}

export interface IBillPaymentMethods {
  EFT: boolean;
  CREDITCARD: boolean;
  INTERAC: boolean;
}

/**
 * The methods offered for paying a bill.
 *
 * - Bank (EFT): only through the lease's PAD, so Auto-Pay must be on for the lease and the PAD
 *   must be complete and the payer's own.
 * - Card: new on bills, so it shows only once its flag is explicitly on, and only through Stripe,
 *   which can tell a credit card from a debit card before the surcharge is set.
 * - Interac: whenever a vendor is set and the flag isn't off.
 */
export const billPaymentMethods = (input: {
  flags: IBillPaymentFlags;
  lease: IAutoPayLease | undefined;
  payerStripeCustomerId: string | undefined;
}): IBillPaymentMethods => {
  const { flags, lease, payerStripeCustomerId } = input;
  const vendors = flags.paymentVendorsList ?? {};
  return {
    EFT:
      vendors['EFT'] !== undefined &&
      flags.autoDebitEnabled === true &&
      lease?.policies?.autoPaymentSetup === true &&
      payerOwnsPAD(lease, payerStripeCustomerId) &&
      flags.paymentOptionBankEnabled !== false,
    CREDITCARD:
      vendors['CREDITCARD'] !== undefined &&
      flags.paymentOptionCcEnabled === true &&
      vendors['CREDITCARD'] === 'STRIPE',
    INTERAC: vendors['INTERAC'] !== undefined && flags.paymentOptionInteracEnabled !== false,
  };
};

/** The most one payment may be when the `max-transaction-amount` flag isn't set. */
export const DEFAULT_MAX_TRANSACTION_AMOUNT = 1500;

/** The most one payment may be: the `max-transaction-amount` flag, or the default. */
export const paymentAmountLimit = (maxTransactionAmount?: unknown): number => {
  const flag = Number(maxTransactionAmount);
  return flag > 0 ? flag : DEFAULT_MAX_TRANSACTION_AMOUNT;
};

/** An amount over the limit. A missing or zero amount never is. */
export const exceedsPaymentLimit = (amount: number | string | undefined, limit: number): boolean =>
  !!amount && Number(amount) > limit;

export const paymentLimitMessage = (limit: number) =>
  `Amount cannot exceed ${formatCurrency(limit)}`;

/** The most a card surcharge may be, under the card networks' Canadian rules. */
export const MAX_CARD_SURCHARGE_RATE = 0.024;

/**
 * The surcharge rate from the `credit-card-surcharge` flag, for the notice only: the server quotes
 * the surcharge from the card. Never above 2.4%.
 */
export const cardSurchargeRate = (flag?: { PERCENT?: unknown }): number =>
  Math.min(Math.max(Number(flag?.PERCENT) || 0, 0), MAX_CARD_SURCHARGE_RATE);

export const formatRate = (rate: number) => `${Number((rate * 100).toFixed(2))}%`;

/**
 * Card networks require the surcharge to be disclosed before the payer enters their card, saying
 * who charges it (the merchant, not Visa: Visa Canada surcharging FAQ), that it is no more than
 * our cost of acceptance (Mastercard Canada surcharge FAQ) and that only credit cards pay it.
 * @param rate - the `credit-card-surcharge` rate, e.g. 0.024
 */
export const cardSurchargeNotice = (rate: number) =>
  `Realhaus adds a ${formatRate(rate)} surcharge to Visa and Mastercard credit cards. ` +
  "It isn't more than our cost of accepting them, and it's charged by Realhaus, not by Visa or " +
  'Mastercard. Debit and prepaid cards have no surcharge.';

/** Bills take Visa and Mastercard only; the server refuses other brands. */
export const BILL_CARD_BRANDS_NOTICE = 'We accept Visa and Mastercard for bill payments.';

/**
 * Why a card payment carries no surcharge (see getCardSurcharge on the server):
 * DISABLED (not switched on), NOT_CREDIT (debit or prepaid card), CARD_BRAND, QUEBEC.
 */
export type CardSurchargeExemption = 'DISABLED' | 'NOT_CREDIT' | 'CARD_BRAND' | 'QUEBEC';

/** `POST /wallet/card-quote`: what a bill costs on the card the payer entered. */
export interface ICardQuote {
  billAmount: number;
  surcharge: number;
  /** bill plus surcharge: what the card is charged */
  total: number;
  rate: number;
  applied: boolean;
  exemption?: CardSurchargeExemption;
  funding?: string;
  brand?: string;
}

/** `POST /wallet/bill-quote`: what a bill costs by bank or Interac: the transaction fee and the total charged. */
export interface IBillQuote {
  billAmount: number;
  EFT: { fee: number; netAmount: number };
  INTERAC: { fee: number; netAmount: number };
}

/** `POST /wallet/payment`: the vendor details a payment carries. */
export interface IVendorPayload {
  stripe?: {
    returnUrl?: string;
    successUrl?: string;
    /** the card the payer entered (Stripe ConfirmationToken), for card payments of bills */
    confirmationTokenId?: string;
  };
}

/** `POST /wallet/payment`: the server's answer to a payment. */
export interface IBillPayResponse {
  errorMsg?: string;
  trxRefId?: string;
  interacUrl?: string;
  trxLogId?: string;
  paramountInteracPayload?: {
    details: string;
    merchantId: string;
    iv: string;
    paymentUrl: string;
  };
  stripe?: {
    checkoutSessionId: string;
    checkoutSessionClientSecret: string;
  };
  /** card payment of a bill; clientSecret is set when the card needs 3-D Secure */
  stripeCard?: {
    paymentIntentId: string;
    status: string;
    clientSecret?: string;
  };
}

/** The line shown in place of the surcharge when a card pays none. */
export const NO_SURCHARGE: Record<CardSurchargeExemption, string | undefined> = {
  DISABLED: undefined,
  NOT_CREDIT: 'No surcharge on debit or prepaid cards',
  CARD_BRAND: 'No surcharge on this card',
  QUEBEC: 'No surcharge in Quebec',
};
