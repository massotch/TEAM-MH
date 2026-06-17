/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum LeadStatus {
  NEW = 'new',
  NOT_INTERESTED = 'not_interested',
  CUSTOMER = 'customer',
  TELUS_SYNCED = 'telus_synced'
}

export interface BusinessLead {
  id: string;
  name: string;
  ownerName: string | null;
  address: string;
  phoneNumber: string;
  industry: string;
  city: string;
  status: LeadStatus;
  isTelusCustomer: boolean | null;
  isInternetAvailable: boolean | null;
  carrier: string | null;
  spid: string | null;
  internetEligibilityHint: string | null;
  website: string | null;
  lastContactedDate: string | null;
  notes: string;
  createdAt: string;
}

export interface LeadSearchFilter {
  sector: string;
  city: string;
}
