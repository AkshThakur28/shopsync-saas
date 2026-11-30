export type DataMode = 'sample' | 'api';

export type UserRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export type MemberStatus = 'ACTIVE' | 'INVITED' | 'SUSPENDED';

export interface User {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  jobTitle?: string;
  timezone?: string;
  twoFactorEnabled?: boolean;
  lastLoginAt?: string;
}

export interface BusinessWorkspace {
  id: string;
  name: string;
  slug: string;
  plan: string;
  currency: string;
  timezone: string;
  contactEmail: string;
  website?: string;
  createdAt: string;
  isSample?: boolean;
}

export interface AuthSession {
  accessToken?: string;
  tokenType?: 'Bearer';
  expiresAt?: string;
  user: User;
  business: BusinessWorkspace;
  workspaces: BusinessWorkspace[];
  mode: DataMode;
}

export interface LoginPayload {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface RegisterPayload {
  businessName: string;
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptedTerms: boolean;
}

export type StoreConnectionStatus = 'CONNECTED' | 'SYNCING' | 'ERROR' | 'DISCONNECTED';

export interface ShopifyStore {
  id: string;
  name: string;
  shopifyDomain: string;
  status: StoreConnectionStatus;
  currency?: string;
  country?: string;
  lastSyncedAt: string | null;
  productsCount: number;
  ordersCount: number;
  customersCount: number;
  installedAt: string;
  apiVersion?: string;
  scopes?: string[];
  errorMessage?: string | null;
  isSample?: boolean;
}

export interface ShopifyOAuthInitResponse {
  authorizationUrl: string;
  state: string;
  shopDomain: string;
}

export type ProductStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED';

export interface Product {
  id: string;
  shopifyProductId: string;
  title: string;
  sku: string | null;
  vendor: string;
  category?: string;
  status: ProductStatus;
  price: number | null;
  currency: string;
  inventoryQuantity: number | null;
  imageUrl: string | null;
  storeId: string;
  storeName: string;
  updatedAt: string;
  description?: string;
  variantsCount?: number;
}

export type OrderPaymentStatus =
  | 'PAID'
  | 'PENDING'
  | 'AUTHORIZED'
  | 'PARTIALLY_PAID'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'VOIDED'
  | 'EXPIRED';

export type OrderFulfillmentStatus = 'FULFILLED' | 'UNFULFILLED' | 'PARTIAL' | 'CANCELLED';

export interface OrderLineItem {
  id: string;
  title: string;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  createdAt: string;
  subtotal: number;
  shippingTotal: number;
  taxTotal: number;
  totalAmount: number;
  currency: string;
  paymentStatus: OrderPaymentStatus;
  fulfillmentStatus: OrderFulfillmentStatus;
  storeId: string;
  storeName: string;
  shippingAddress?: {
    line1: string;
    city: string;
    region: string;
    postalCode: string;
    country: string;
  };
  lineItems: OrderLineItem[];
  notes?: string | null;
}

export interface Customer {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  totalOrders: number;
  totalSpent: number;
  currency: string | null;
  lastActivityAt: string | null;
  storeId: string;
  storeName: string;
  acceptsMarketing?: boolean;
  location?: string | null;
}

export type SyncResourceType = 'ALL' | 'PRODUCTS' | 'ORDERS' | 'CUSTOMERS';

export type SyncJobStatus = 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL';

export interface SyncResourceSummary {
  resource: Exclude<SyncResourceType, 'ALL'>;
  status: SyncJobStatus;
  lastSyncedAt: string | null;
  recordsSynced: number;
  errorMessage?: string | null;
}

export interface SyncJob {
  id: string;
  storeId: string;
  storeName: string;
  resource: SyncResourceType;
  status: SyncJobStatus;
  startedAt: string;
  completedAt: string | null;
  recordsSynced: number;
  durationSeconds: number | null;
  triggeredBy: string;
  errorMessage: string | null;
  retryable: boolean;
  /** The run belongs to a store that is now disconnected. */
  isHistorical?: boolean;
}

export interface TeamMember {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: MemberStatus;
  joinedAt: string;
  lastActiveAt: string | null;
  avatarUrl?: string;
}

export interface CreateMemberPayload {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
}

export interface UpdateMemberPayload {
  fullName?: string;
  email?: string;
  role?: UserRole;
  password?: string;
}

export interface UpdateProfilePayload {
  fullName?: string;
  email?: string;
  currentPassword?: string;
  newPassword?: string;
  jobTitle?: string;
  timezone?: string;
  twoFactorEnabled?: boolean;
}

export interface SendInvitationPayload {
  email: string;
  role: UserRole;
}

export interface InvitationDetails {
  id: string;
  email: string;
  role: UserRole;
  tenantId: string;
  tenantName: string;
  expiresAt: string;
  isExpired: boolean;
  accountExists: boolean;
}

export interface AcceptInvitationPayload {
  token: string;
  fullName: string;
  password: string;
}

export interface DashboardMetrics {
  connectedStoresCount: number;
  totalProducts: number;
  totalOrders: number;
  totalCustomers: number;
  currency: string;
  lastSyncAt: string | null;
  // Period-over-period change; null when the data source does not provide it.
  ordersChangePct: number | null;
  productsChangePct: number | null;
  customersChangePct: number | null;
}

export interface SalesTrendPoint {
  date: string;
  label: string;
  orders: number;
  sales: number;
}

export interface ProductDistributionPoint {
  name: string;
  count: number;
  sharePct: number;
}

export interface DashboardOverviewData {
  metrics: DashboardMetrics;
  salesSeries: SalesTrendPoint[];
  productDistribution: ProductDistributionPoint[];
  recentOrders: Order[];
  recentSyncJobs: SyncJob[];
  stores: ShopifyStore[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiErrorShape {
  status: number;
  message: string;
  code?: string;
  details?: Record<string, string[]>;
}
