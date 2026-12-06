export interface PublicCustomer {
  id: string;
  name: string;
  phone: string;
  createdAt: Date;
  ordersCount?: number;
  lastOrder?: {
    folio: string;
    status: string;
    totalCents: number;
    createdAt: string;
  } | null;
}
