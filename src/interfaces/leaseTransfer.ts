import {
  LeaseTransferReleaseMode,
  LeaseTransferStatus,
} from '../enums/lease';
import { IEntity } from './entity';
import { ILeaseSignature } from './lease';

export interface ILeaseTransferTerms {
  releaseMode: LeaseTransferReleaseMode;
  /** Required when releaseMode is BACKUP_UNTIL. */
  backupUntil?: number;
  /** Deposit assigned to the incoming tenant, capped at one month's rent. */
  carriedDepositAmount: number;
  /** Amount over the cap that is refunded to the outgoing tenant. */
  depositRefundToOutgoing: number;
  /** Accrued interest that transfers with the deposit. */
  depositInterest: number;
  conditionReportRequired: boolean;
}

export interface ILeaseTransferRequest {
  leaseId: string;
  ownerId: string;
  fromTenantId: string;
  /** The outgoing tenant's first name, so the other parties can name them. */
  fromTenantFirstname?: string;
  toTenantId?: string;
  toTenantEmail: string;
  toTenantFirstname: string;
  effectiveDate: number;
  note?: string;
  status: LeaseTransferStatus;
  requestedAt: number;
  /** Landlord must respond by this time; consent is deemed after it. */
  expiresAt: number;
  respondedAt?: number;
  declineReason?: string;
  terms?: ILeaseTransferTerms;
  successorLeaseId?: string;
  assignmentDocumentUrl?: string;
  /** Sign-offs on the assignment document: outgoing tenant, incoming tenant and landlord. */
  assignmentSignatures: ILeaseSignature[];
  conditionReportAcknowledgedAt?: number;
  /** The listing of the lease, so the person taking over can apply to it. */
  listingId?: string;
  /** When the landlord asked the person taking over to submit a rent application. */
  applicationRequestedAt?: number;
}
export type IdLeaseTransferRequest = IEntity & ILeaseTransferRequest;
