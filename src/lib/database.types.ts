// Types de la base Supabase, alignés sur supabase/migrations.
// Ils peuvent être régénérés avec : npx supabase gen types typescript --linked
// (vérifier ensuite que les alias en bas de fichier restent valides).

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type AppRole = 'admin' | 'cashier';
export type SaleStatus = 'completed' | 'partially_refunded' | 'refunded' | 'cancelled';
export type PaymentStatus = 'paid' | 'pending';
export type StockMovementType = 'sale' | 'sale_cancel' | 'restock' | 'adjustment';
export type ReceiptFormat = '80mm' | '58mm' | 'a4';

type Table<Row, Insert, Update, Relationships extends unknown[] = []> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: Relationships;
};

export type ProfileRow = {
  id: string;
  full_name: string;
  email: string | null;
  role: AppRole;
  permissions: string[];
  is_active: boolean;
  shop_id: string | null;
  created_at: string;
  updated_at: string;
};

export type ShopRow = {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type SettingsRow = {
  id: number;
  name: string;
  tagline: string | null;
  logo_url: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  receipt_footer: string | null;
  receipt_format: ReceiptFormat;
  receipt_prefix: string;
  stock_enabled: boolean;
  pos_show_images: boolean;
  timezone: string;
  created_at: string;
  updated_at: string;
};

export type CategoryRow = {
  id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ProductRow = {
  id: string;
  name: string;
  description: string | null;
  category_id: string | null;
  price: number;
  image_url: string | null;
  is_available: boolean;
  is_archived: boolean;
  track_stock: boolean;
  stock_quantity: number;
  minimum_stock: number;
  shop_id: string;
  created_at: string;
  updated_at: string;
};

export type PaymentMethodRow = {
  code: string;
  label: string;
  is_active: boolean;
  sort_order: number;
  created_at: string;
};

export type SaleRow = {
  id: string;
  receipt_number: string;
  cashier_id: string;
  cashier_name: string;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  refunded_amount: number;
  payment_method: string;
  payment_method_label: string;
  payment_status: PaymentStatus;
  sale_status: SaleStatus;
  item_count: number;
  note: string | null;
  idempotency_key: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_at: string;
  // Ventes à crédit : client, puis règlement.
  customer_name: string | null;
  customer_phone: string | null;
  paid_at: string | null;
  settled_by: string | null;
  settled_payment_method: string | null;
  settled_payment_label: string | null;
  customer_id: string | null;
  shop_id: string;
  /** Vente corrigée : vente d'origine (annulée) qu'elle remplace. */
  amended_from?: string | null;
};

export type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  phone_key: string | null;
  note: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PurchaseRequestStatus = 'pending' | 'bought' | 'cancelled';

export type PurchaseRequestRow = {
  id: string;
  client_key: string;
  shop_id: string;
  label: string;
  quantity: string | null;
  note: string | null;
  status: PurchaseRequestStatus;
  created_by: string;
  created_by_name: string;
  created_at: string;
  done_at: string | null;
  done_by_name: string | null;
  urgent?: boolean;
};

export type RoomRow = { id: string; shop_id: string; name: string; sort_order: number; is_active: boolean; created_at: string };

export type RoomStayRow = {
  id: string;
  room_id: string;
  guest_name: string;
  guest_phone: string | null;
  nights: number;
  note: string | null;
  status: 'occupied' | 'checked_out' | 'cancelled';
  check_in_at: string;
  checked_out_at: string | null;
  nights_billed: number | null;
  sale_id: string | null;
  product_id?: string | null;
  created_by: string;
  created_by_name: string;
  closed_by_name: string | null;
  cancel_reason: string | null;
};

export type PoolPriceRow = { kind: 'journee' | 'nuitee'; label: string; price: number; updated_at: string };

export type PoolSaleRow = {
  id: string;
  client_key: string;
  ticket_number: string;
  shop_id: string;
  business_date: string;
  kind: 'journee' | 'nuitee';
  label: string;
  unit_price: number;
  quantity: number;
  total: number;
  payment_method: 'cash' | 'orange_money';
  user_id: string;
  user_name: string;
  sold_at: string;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
};

export type CashClosingRow = {
  id: string;
  client_key: string;
  shop_id: string;
  business_date: string;
  user_id: string;
  user_name: string;
  opening_float: number;
  cash_sales: number;
  credit_settled_cash: number;
  expenses: number;
  expected: number;
  counted: number;
  difference: number;
  note: string | null;
  created_at: string;
};

export type ProductBarcodeRow = { code: string; product_id: string; shop_id: string; created_at: string };

export type CashierScreen = 'journee' | 'depenses' | 'achats' | 'cloture';
export type CashierScreensRow = { user_id: string; screens: CashierScreen[]; updated_at: string };

export type ExpenseRow = {
  id: string;
  shop_id: string;
  business_date: string;
  label: string;
  amount: number;
  created_by: string;
  created_by_name: string;
  created_at: string;
};

export type SaleItemRow = {
  id: string;
  sale_id: string;
  product_id: string;
  product_name: string;
  category_name: string | null;
  unit_price: number;
  quantity: number;
  line_total: number;
};

export type StockMovementRow = {
  id: string;
  product_id: string;
  movement_type: StockMovementType;
  quantity: number;
  stock_after: number;
  reason: string | null;
  sale_id: string | null;
  user_id: string;
  created_at: string;
};

export type RefundRow = {
  id: string;
  sale_id: string;
  amount: number;
  reason: string;
  user_id: string;
  created_at: string;
};

export type AuditLogRow = {
  id: number;
  user_id: string | null;
  user_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Json;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        ProfileRow,
        { id: string; full_name?: string; email?: string | null; role?: AppRole; permissions?: string[]; is_active?: boolean },
        { full_name?: string; role?: AppRole; permissions?: string[]; is_active?: boolean; shop_id?: string | null }
      >;
      shops: Table<ShopRow, never, { name?: string; sort_order?: number; is_active?: boolean }>;
      restaurant_settings: Table<
        SettingsRow,
        Partial<SettingsRow>,
        Partial<Omit<SettingsRow, 'id' | 'created_at' | 'updated_at'>>
      >;
      categories: Table<
        CategoryRow,
        { name: string; description?: string | null; sort_order?: number; is_active?: boolean },
        { name?: string; description?: string | null; sort_order?: number; is_active?: boolean }
      >;
      products: Table<
        ProductRow,
        {
          name: string;
          price: number;
          // Obligatoire en base (migration des boutiques).
          shop_id?: string;
          description?: string | null;
          category_id?: string | null;
          image_url?: string | null;
          is_available?: boolean;
          is_archived?: boolean;
          track_stock?: boolean;
          minimum_stock?: number;
        },
        {
          name?: string;
          price?: number;
          description?: string | null;
          category_id?: string | null;
          image_url?: string | null;
          is_available?: boolean;
          is_archived?: boolean;
          track_stock?: boolean;
          minimum_stock?: number;
        },
        [
          {
            foreignKeyName: 'products_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ]
      >;
      payment_methods: Table<
        PaymentMethodRow,
        { code: string; label: string; is_active?: boolean; sort_order?: number },
        { label?: string; is_active?: boolean; sort_order?: number }
      >;
      sales: Table<SaleRow, never, never>;
      expenses: Table<ExpenseRow, never, never>;
      purchase_requests: Table<PurchaseRequestRow, never, never>;
      cash_closings: Table<CashClosingRow, never, never>;
      pool_prices: Table<PoolPriceRow, never, { price?: number; label?: string; updated_at?: string }>;
      pool_sales: Table<PoolSaleRow, never, never>;
      rooms: Table<RoomRow, { name: string; shop_id?: string; sort_order?: number }, { name?: string; sort_order?: number; is_active?: boolean }>;
      room_stays: Table<RoomStayRow, never, never>;
      product_barcodes: Table<ProductBarcodeRow, { code: string; product_id: string; shop_id?: string }, never>;
      cashier_screens: Table<CashierScreensRow, { user_id: string; screens: CashierScreen[]; updated_at?: string }, { screens?: CashierScreen[]; updated_at?: string }>;
      product_costs: Table<{ product_id: string; cost_price: number; updated_by: string | null; updated_at: string }, never, never>;
      customers: Table<CustomerRow, never, Partial<Pick<CustomerRow, 'name' | 'phone' | 'note' | 'is_active'>>>;
      sale_items: Table<
        SaleItemRow,
        never,
        never,
        [
          {
            foreignKeyName: 'sale_items_sale_id_fkey';
            columns: ['sale_id'];
            isOneToOne: false;
            referencedRelation: 'sales';
            referencedColumns: ['id'];
          },
        ]
      >;
      stock_movements: Table<
        StockMovementRow,
        never,
        never,
        [
          {
            foreignKeyName: 'stock_movements_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_movements_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ]
      >;
      refunds: Table<
        RefundRow,
        never,
        never,
        [
          {
            foreignKeyName: 'refunds_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ]
      >;
      audit_logs: Table<AuditLogRow, never, never>;
    };
    Views: { [_ in never]: never };
    Functions: {
      get_branding: { Args: Record<string, never>; Returns: Json };
      is_admin: { Args: Record<string, never>; Returns: boolean };
      is_active_user: { Args: Record<string, never>; Returns: boolean };
      has_permission: { Args: { p_permission: string }; Returns: boolean };
      create_sale: {
        Args: {
          p_items: Json;
          p_payment_method: string;
          p_idempotency_key: string;
          p_discount_amount?: number;
          p_note?: string | null;
          p_customer_name?: string | null;
          p_customer_phone?: string | null;
          p_customer_id?: string | null;
          p_shop_id?: string | null;
        };
        Returns: Json;
      };
      create_customer: { Args: { p_name: string; p_phone?: string | null; p_note?: string | null }; Returns: string };
      add_expense: {
        Args: { p_label: string; p_amount: number; p_shop_id?: string | null; p_day?: string | null };
        Returns: string;
      };
      current_business_day: { Args: Record<string, never>; Returns: string };
      add_expense_once: { Args: { p_client_key: string; p_label: string; p_amount: number }; Returns: string };
      add_purchase_request: {
        Args: { p_client_key: string; p_label: string; p_quantity?: string | null; p_note?: string | null; p_shop_id?: string | null };
        Returns: string;
      };
      set_purchase_request_status: { Args: { p_id: string; p_status: string }; Returns: undefined };
      add_purchase_request_v2: {
        Args: { p_client_key: string; p_label: string; p_quantity?: string | null; p_note?: string | null; p_urgent?: boolean };
        Returns: string;
      };
      cash_closing_preview: { Args: Record<string, never>; Returns: Json };
      add_pool_sale: {
        Args: { p_client_key: string; p_kind: string; p_quantity: number; p_payment_method: string; p_sold_at?: string | null };
        Returns: Json;
      };
      cancel_pool_sale: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      room_check_in: {
        Args: { p_room: string; p_guest: string; p_phone?: string | null; p_nights?: number; p_note?: string | null; p_product?: string | null };
        Returns: string;
      };
      room_check_out: { Args: { p_stay: string; p_nights: number; p_payment_method: string; p_product?: string | null }; Returns: Json };
      room_cancel_stay: { Args: { p_stay: string; p_reason: string }; Returns: undefined };
      add_cash_closing: {
        Args: { p_client_key: string; p_opening_float: number; p_counted: number; p_note?: string | null };
        Returns: string;
      };
      set_product_cost: { Args: { p_product_id: string; p_cost: number | null }; Returns: undefined };
      settle_credit: { Args: { p_sale_id: string; p_payment_method: string }; Returns: Json };
      cancel_sale: { Args: { p_sale_id: string; p_reason: string }; Returns: undefined };
      amend_sale: {
        Args: {
          p_sale_id: string;
          p_items: Json;
          p_payment_method: string;
          p_reason: string;
          p_idempotency_key: string;
          p_discount_amount?: number | null;
        };
        Returns: Json;
      };
      refund_sale: { Args: { p_sale_id: string; p_amount: number; p_reason: string }; Returns: Json };
      record_stock_movement: {
        Args: { p_product_id: string; p_movement_type: string; p_quantity: number; p_reason?: string | null };
        Returns: number;
      };
      get_sales_report: { Args: { p_from: string; p_to: string; p_shop_id?: string | null }; Returns: Json };
      get_dashboard_summary: { Args: { p_shop_id?: string | null }; Returns: Json };
      log_admin_event: {
        Args: { p_action: string; p_entity_type: string; p_entity_id: string; p_details?: Json };
        Returns: undefined;
      };
    };
    Enums: {
      app_role: AppRole;
      sale_status: SaleStatus;
      payment_status: PaymentStatus;
      stock_movement_type: StockMovementType;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

// ---------------------------------------------------------------------------
// Formes renvoyées par les fonctions SQL (jsonb)
// ---------------------------------------------------------------------------
export type CreateSaleResult = {
  sale_id: string;
  receipt_number: string;
  total_amount: number;
  replayed: boolean;
};

export type SalesReport = {
  from: string;
  to: string;
  timezone: string;
  gross_sales: number;
  refunds_total: number;
  refunds_count: number;
  net_revenue: number;
  discount_total: number;
  sales_count: number;
  average_basket: number;
  items_sold: number;
  cancelled_count: number;
  cancelled_amount: number;
  by_day: { day: string; gross: number; refunds: number; net: number; count: number }[];
  by_payment_method: { code: string; label: string; count: number; gross: number; refunds: number; net: number }[];
  top_products: { product_id: string; name: string; quantity: number; revenue: number }[];
  by_category: { name: string; quantity: number; revenue: number }[];
  /** Boutiques côte à côte (une seule si le rapport porte sur une boutique). */
  by_shop?: { shop_id: string; name: string; count: number; gross: number; refunds: number; net: number }[];
  /** Administrateur seulement : marge sur les lignes dont le prix d'achat est connu. */
  margin?: { revenue_with_cost: number; cost_total: number; margin: number; revenue_without_cost: number };
  top_margin?: { product_id: string; name: string; quantity: number; revenue: number; cost: number; margin: number }[];
  by_cashier: {
    cashier_id: string;
    name: string;
    count: number;
    gross: number;
    refunds: number;
    net: number;
    cancelled_count: number;
  }[];
};

export type DashboardSummary = {
  today: string;
  timezone: string;
  periods: Record<'today' | 'week' | 'month', { gross: number; refunds: number; net: number; count: number }>;
  active_products: number;
  low_stock_products: number;
};

export type Branding = { name: string; tagline: string | null; logo_url: string | null };
