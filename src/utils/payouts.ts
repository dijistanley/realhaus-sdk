/**
 * Payout (Stripe Connect) rules shared by the web app and the mobile app.
 */

export interface BankPersonaSignals {
  /** The user already has a payout (Stripe Connect) account. */
  hasPayoutAccount: boolean;
  /** The user owns at least one property or a lease as its owner. */
  ownsPropertyOrLease: boolean;
  /** The user is a tenant on at least one lease. */
  hasTenantLease: boolean;
  /** The persona they last used the app as, if known. */
  lastMode?: 'landlord' | 'tenant';
}

/**
 * Which blocks of the payouts / bank page to show ("Get paid as a landlord", "Paying rent as a
 * tenant"). The page is shared by both personas and a person can be both, so it shows each block
 * only when a signal says it applies. With no signal at all it shows both: the page is never blank.
 */
export const bankPersonaView = (signals: BankPersonaSignals) => {
  const landlord =
    signals.hasPayoutAccount || signals.ownsPropertyOrLease || signals.lastMode === 'landlord';
  const tenant = signals.hasTenantLease || signals.lastMode === 'tenant';

  if (!landlord && !tenant) return { showLandlord: true, showTenant: true };
  return { showLandlord: landlord, showTenant: tenant };
};
