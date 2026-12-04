import { RentApplicationStatus } from '../enums/rentApplication';
import { IEntity } from './entity';

export interface IRentApplicationForm {
  moveinDate: number;
  hasPets: boolean;
  hasVehicle: boolean;
  smokes: boolean;
}
export interface IRentApplication {
  tenantId: string;
  listingId: string;
  dateSubmitted: number;
  application: IRentApplicationForm;
  status: RentApplicationStatus;
  statusReason?: string;
  statusDate?: number;
  /**
   * Set when the application is for the person taking over a lease through a transfer. It lets the
   * landlord screen them; it never leads to a new lease, because the transfer creates that.
   */
  leaseTransferId?: string;
}

export type IdRentApplication = IEntity & IRentApplication;