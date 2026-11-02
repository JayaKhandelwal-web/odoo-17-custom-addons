/** @odoo-module **/

import { Component, useState, onMounted, onWillUnmount } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

class InventoryApp extends Component {
    static template = "tranzact_inventory.InventoryApp";

    setup() {
        this.rpc = useService("rpc");
        this.notification = useService("notification");


        this.tabs = [
            { key: "item_master", label: "Item Master" },
            { key: "inventory_approvals", label: "Inventory Approvals" },
            { key: "stock_movement", label: "Stock Movement" },
            { key: "barcode", label: "Barcode" },
        ];

        // All 17 available columns (Item Id and Item Name are fixed/always-on)
        this.ALL_COLUMNS = [
            { key: 'item_id',               label: 'Item Id',                fixed: true },
            { key: 'name',                  label: 'Item Name',              fixed: true },
            { key: 'category',              label: 'Item Category',          fixed: false },
            { key: 'current_stock',         label: 'Current Stock',          fixed: false },
            { key: 'uom',                   label: 'Unit',                   fixed: false },
            { key: 'default_price',         label: 'Default Price',          fixed: false },
            { key: 'regular_buying_price',  label: 'Regular Buying Price',   fixed: false },
            { key: 'wholesale_buying_price',label: 'Wholesale Buying Price', fixed: false },
            { key: 'regular_selling_price', label: 'Regular Selling Price',  fixed: false },
            { key: 'mrp',                   label: 'MRP',                    fixed: false },
            { key: 'dealer_price',          label: 'Dealer Price',           fixed: false },
            { key: 'distributor_price',     label: 'Distributor Price',      fixed: false },
            { key: 'buy_sell_both',         label: 'Type',                   fixed: false },
            { key: 'hsn_code',              label: 'HSN Code',               fixed: false },
            { key: 'tax',                   label: 'Tax',                    fixed: false },
            { key: 'min_stock_qty',         label: 'Min Stock Level',        fixed: false },
            { key: 'max_stock_qty',         label: 'Max Stock Level',        fixed: false },
            { key: 'location',              label: 'Location',               fixed: false },
            { key: 'vehicle',              label: 'Vehicle',                fixed: false },
            { key: 'parts_purchased_from', label: 'Vendors',                 fixed: false },
        ];

        this.state = useState({
            currentView: "list",
            activeTab: "item_master",
            companyName: "Loading…",
            items: [],
            analytics: { negative_stock: 0, low_stock: 0, excess_stock: 0 },
            stores: [],
            categories: [],
            locations: [],
            filters: { product_type: "product", store_id: "", status: "all" },
            searchId: "",
            searchName: "",
            searchCategory: "",
            searchType: "",
            searchHsn: "",
            searchLocation: "",
            searchVehicle: "",
            searchParts: "",
            loading: false,
            lastUpdated: "",
            selectedItems: [],
            selectAll: false,
            sortField: "item_id",
            sortDir: "desc",
            showAddModal: false,
            showEditModal: false,
            nextItemId: "AT00001",
            newItem: this._blankItem(),
            editItem: null,
            // Detail view
            detailItem: null,
            detailTab: "item_details",
            detailSection: "primary",
            // Insights
            insightsPurchase: [],
            insightsSales: [],
            // View Batches
            batchRecords: [],
            batchTotal: 0,
            batchPage: 1,
            batchPerPage: 20,
            batchSortField: 'creation_date',
            batchSortDir: 'desc',
            batchFilters: { search_barcode: '', search_approval_doc: '', search_created_by: '', search_info1: '', search_info2: '', search_from_store: '', search_to_store: '', search_last_modified_by: '' },
            // Item History
            historyRecords: [],
            historyTotal: 0,
            historyPage: 1,
            historyPerPage: 20,
            historyFilters: { store_id: "", search_changed_via: "", search_reference: "", search_comment: "" },
            // Inventory Approvals
            approvals: [],
            approvalsTotal: 0,
            approvalsPage: 1,
            approvalsPerPage: 15,
            approvalsSort: { field: 'approval_id', dir: 'desc' },
            approvalsStatusFilter: 'all',
            approvalsSearch: { approval_id: '', document_number: '', created_by: '', action_by: '' },
            approvalsLoading: false,
            approvalsVisibleColumns: this._loadApprovalColumns(),
            approvalsShowColDropdown: false,
            // Stock Movement
            stockMovements: [],
            stockMovementsTotal: 0,
            stockMovementsPage: 1,
            stockMovementsPerPage: 20,
            stockMovementsSort: { field: 'date', dir: 'desc' },
            stockMovementsSearch: { name: '', from_store: '', to_store: '', user: '' },
            stockMovementsMovementType: 'all',
            stockMovementsStatus: 'all',
            stockMovementsDateFrom: '',
            stockMovementsDateTo: '',
            stockMovementsLoading: false,
            stockMovementsVisibleColumns: this._loadSmColumns(),
            stockMovementsShowColDropdown: false,
            // Barcode
            barcodeList: [],
            barcodeListTotal: 0,
            barcodeListPage: 1,
            barcodeListPerPage: 20,
            barcodeListSort: { field: 'creation_date', dir: 'desc' },
            barcodeListItemStatus: 'all',
            barcodeListSearch: { barcode: '', approval_doc: '', item_id: '', item_name: '', created_by: '' },
            barcodeListLoading: false,
            barcodeVisibleColumns: this._loadBarcodeColumns(),
            barcodeShowColDropdown: false,
            // Stock Actions
            showStockActionsMenu: false,
            showAddReduceModal: false,
            showSetMinMaxModal: false,
            addReduceForm: { action: 'add', quantity: '', store_id: '', comment: '' },
            addReduceRowItem: null,
            setMinMaxForm: { min_stock_qty: '', max_stock_qty: '', store_levels: [] },
            // Sidebar
            sidebarOpen: false,
            sidebarOpenModule: null,
            // Show/Hide Columns (loaded from localStorage if available)
            visibleColumns: this._loadVisibleColumns(),
            showColDropdown: false,
            // Edit modals
            showEditBasicModal: false,
            showEditPriceModal: false,
            // Toast notification
            toastVisible: false,
            toastMsg: '',
            toastType: 'success',   // 'success' | 'error' | 'warning'

            // Attachments
            attachments: [],
            deleteAttachConfirm: null,
            showUploadModal: false,
            pendingFiles: [],
            isDragging: false,
            uploading: false,
            // Settings
            settingsSection: 'users',
            settingsExpandedSections: { userManagement: true, addresses: false, accounts: false, documents: false, inventory: false, production: false, buyersSuppliers: false, gstApi: false },
            // Inventory Settings — Stores
            invStoresTab: 'in_stock',
            invStoresList: [],
            invStoresMenuOpen: null,
            // Inventory Settings — Locations (tree)
            invLocationsFlat: [],
            invLocationsExpanded: {},
            invLocationsMenuOpen: null,
            invLocationsAddModal: false,
            invLocationsEditModal: false,
            invLocationsDeleteModal: false,
            invLocationsDeleteId: null,
            invLocationsAddParentId: null,
            invLocationsAddParentName: '',
            invLocationsForm: { name: '', code: '' },
            invLocationsEditId: null,
            // Sub-location management modal
            invSubLocModal: false,
            invSubLocParentId: null,
            invSubLocParentName: '',
            invSubLocList: [],
            invSubLocMenuOpen: null,
            invSubLocAddMode: false,
            invSubLocAddForm: { name: '', code: '' },
            invSubLocEditId: null,
            invSubLocEditForm: { name: '', code: '' },
            invSubLocDeleteModal: false,
            invSubLocDeleteId: null,
            settingsUsers: [],
            settingsUsersTotal: 0,
            settingsUsersPage: 1,
            settingsUsersPerPage: 7,
            settingsUsersSort: { field: 'name', asc: true },
            settingsUsersFilter: { name: '', email: '', phone: '', team: '' },
            settingsAddUserModal: false,
            settingsNewUser: { name: '', email: '', phone: '', team: '' },
            // Teams
            settingsTeams: [],
            settingsTeamsTotal: 0,
            settingsTeamsPage: 1,
            settingsTeamsPerPage: 7,
            settingsTeamsSort: { field: 'name', asc: true },
            settingsTeamsFilter: { name: '', description: '' },
            settingsAddTeamModal: false,
            settingsNewTeam: { name: '', description: '' },
            // Addresses
            settingsAddresses: [],
            settingsCompanyName: '',
            settingsAddressModal: false,
            settingsAddressEditId: null,
            settingsNewAddress: { name: '', address_line_1: '', address_line_2: '', pincode: '', city: '', state_name: '', country_name: 'India', gst_number: '', gst_type: 'Regular' },
            settingsGstFetching: false,
            settingsGstError: '',
            // Permissions
            settingsPermissions: [],
            settingsPermissionsExpanded: {},
            settingsPermissionsSearch: '',
            settingsPermChecked: {},      // 'itemKey_level' => true/false (current edit state)
            settingsPermUserId: null,     // whose permissions are being viewed/edited
            settingsPermUserName: '',     // display name for the user being edited
            settingsPermSaving: false,    // save-in-progress flag
            settingsPermSaveMsg: '',      // success/error message after save
            // Alerts & Preferences
            alertsEmailEnabled: false,
            alertsWhatsappEnabled: false,
            alertsData: {},
            // Bank Details
            bankDetails: [],
            bankTotal: 0,
            bankPage: 1,
            bankPerPage: '7',
            bankSortCfg: { field: 'id', asc: false },
            bankSearch: { ac_name: '', ac_number: '', bank_name: '', branch: '', swift_code: '', ifsc: '', micr: '', address: '' },
            bankMenuOpen: null,
            bankAddModal: false,
            bankNewRecord: { ac_name: '', ac_number: '', bank_name: '', branch: '', swift_code: '', ifsc: '', micr: '', address: '', is_default: false },
            bankAddError: '',
            // Payment Terms
            ptList: [], ptTotal: 0, ptPage: 1, ptPerPage: '7',
            ptSortCfg: { field: 'id', asc: false },
            ptSearch: { name: '', description: '' },
            ptMenuOpen: null,
            ptAddModal: false,
            ptNewRecord: { name: '', description: '', days: '' },
            ptAddError: '',
            ptEditModal: false,
            ptEditRecord: { id: null, name: '', description: '', days: '' },
            ptEditError: '',
            ptDeleteConfirm: null,

            // Tax Options
            taxOptions: [],

            // Document Number Format
            docSeriesTypes: [],
            docSeriesMenuOpen: null,
            docSeriesAddModal: false,
            docSeriesAddDocType: '',
            docSeriesAddDocLabel: '',
            docSeriesForm: { name: '', prefix: '', next_number: 1, padding: 5, reset_type: 'never' },
            docSeriesEditModal: false,
            docSeriesEditId: null,
            docSeriesEditDocType: '',
            docSeriesEditForm: { name: '', prefix: '', next_number: 1, padding: 5, reset_type: 'never' },
            docSeriesDeleteModal: false,
            docSeriesDeleteId: null,
            docSeriesDeleteDocType: '',

            // Split Options
            soList: [], soTotal: 0, soPage: 1, soPerPage: '7',
            soSortCfg: { field: 'id', asc: false },
            soSearch: { name: '', created_by: '' },
            soAddModal: false,
            soNewRecord: { name: '' },
            soAddError: '',
            soDeleteConfirm: null,

            // Unit of Measurement
            uomList: [], uomTotal: 0, uomPage: 1, uomPerPage: '7',
            uomSortField: 'name', uomSortDir: 'asc',
            uomSearch: { name: '', eway_bill_uom: '', description: '' },
            uomMenuOpen: null,
            uomAddModal: false,
            uomNewRecord: { name: '', eway_bill_uom: '', description: '' },
            uomAddError: '',
            uomEditModal: false,
            uomEditRecord: { id: null, name: '', eway_bill_uom: '', description: '' },
            uomEditError: '',
            uomDeleteConfirm: null,

            // UOM options for doc form line items
            spUomOptions: [],

            // Network — Buyers & Suppliers
            networkCompanies: [],
            networkTotal: 0,
            networkPage: 1,
            networkPerPage: 10,
            networkCategoryFilter: 'All',
            networkTagFilter: '',
            networkStatusFilter: 'Active',
            networkSearchName: '',
            networkSearchContact: '',
            networkSortField: 'added_on',
            networkSortDir: 'desc',
            networkLoading: false,
            networkSelectedIds: [],
            networkSelectAll: false,
            networkTags: [],
            networkShowAddModal: false,
            networkAddForm: {
                contact_person_name: '', contact_person_email: '', contact_person_phone: '',
                name: '', email: '', gst_number: '', gst_type: 'Regular',
                address_line_1: '', address_line_2: '', pincode: '', city: '',
                state_name: '', country_name: 'India', company_reference_code: '',
                category: 'Both', tag_ids: [],
            },
            networkAddError: '',
            networkDetailCompany: null,
            networkDetailSection: 'primary',
            networkDetailLoading: false,
            networkDetailEditMode: false,
            networkDetailForm: null,
            networkShowAddressModal: false,
            networkAddressModalType: 'billing',
            networkAddressForm: { label: '', gst_number: '', line1: '', line2: '', city: '', state_name: '', pincode: '', country_name: 'India', gst_type: 'Regular' },
            networkAddressEditId: null,
            networkShowContactModal: false,
            networkContactForm: { name: '', last_name: '', email: '', phone: '' },
            networkContactEditId: null,
            networkOpenMenuKey: null, // 'contact-{id}' | 'addr-{id}'

            // ── Sales & Purchase ──
            spDocuments: [],
            spTotal: 0,
            spPage: 1,
            spPerPage: 10,
            spLoading: false,
            spFilterType: 'all',
            spFilterInvoice: 'all',
            spFilterGoods: 'all',
            spFilterTransactionStatus: 'all',
            spSearch: '',
            spSortField: 'write_date',
            spSortDir: 'desc',
            spActiveTab: 'sp', // 'sp' | 'all'
            spShowMoreFilters: false,
            spFilterGoodsServices: 'all',
            spTagsOpen: false,
            spShowHideOpen: false,
            spCreateDropdownOpen: false,
            spShowSupplierModal: false,
            spAddCompanyFromSupplierFlow: false,
            spCreateDocType: 'purchase_order',
            spSupplierList: [],
            spSupplierSearch: '',
            spSelectedSupplierId: '',
            spSelectedSupplierName: '',
            spSupplierDropOpen: false,
            // Full document form
            spShowDocForm: false,
            spDocFormBuyer: {},
            spDocFormBillingAddress: {},
            spDocFormDeliveryAddress: {},
            spDocAttachments: [],
            spDocFormSupplier: {},
            spDocFormStores: [],
            spDocFormPaymentTerms: [],
            spDocForm: {
                title: '', document_date: '', delivery_date: '', oc_number: '',
                indent_number: '', payment_term_id: '', store_id: '', store_name: '',
                kind_attention: '', place_of_supply_city: 'Bhopal', place_of_supply_state: 'Madhya Pradesh',
                place_of_supply_country: 'India', additional_discount: 0, advance_to_pay: 0,
                active_tab: '',
            },
            spDocLines: [{ item_id: '', item_name: '', description: '', hsn_sac_code: '', quantity: '', unit: '', price: 0, tax_percent: null }],
            spTaxDropdownIdx: null,
            spExtraCharges: [{ description: '', total: 0, tax_percent: null }],
            spExtraTaxDropdownIdx: null,
            spAdditionalDropdown: false,
            spAdditionalSubTab: null,
            spShowLogistic: false,
            spShowTerms: false,
            spLogisticModal: false,
            spTermsModal: false,
            spDocTypeExpanded: false,
            spTermsDocTypeExpanded: false,
            spLogisticData: { logistic_type: '', description: '', document_types: [], terms: '' },
            spTermsData: { document_types: [], tc_heading: '', description: '' },
            spItemSearchResults: [],
            spItemSearchIdx: null,
            spItemSearchCol: null,
            spVisibleColumns: { documentNumber: true, transactionDetails: true, invoiceStatus: true, goodsStatus: true, lastModifiedDate: true },
            spShowSearchRow: false,
            spColSearch: { companyName: '', documentNumber: '', transactionDetails: '', invoiceStatus: '', goodsStatus: '' },
            spShowCreateModal: false,
            spCreateForm: { company_id: '', company_name: '', transaction_type: 'sales_order', transaction_details: '', invoice_status: 'invoice_pending', goods_status: 'pending', total_amount: 0, notes: '' },
            spCompanySuggestions: [],
            spCompanySearch: '',
        });

        onWillUnmount(() => {
            document.body.classList.remove('tz-inventory-active');
        });

        onMounted(async () => {
            document.body.classList.add('tz-inventory-active');

            await Promise.all([
                this.loadCompany(),
                this.loadItems(),
                this.loadAnalytics(),
                this.loadStores(),
                this.loadCategories(),
                this.loadLocations(),
                this.loadNextItemId(),
            ]);

            // Restore last visited page after all data is ready
            await this._restoreNavState();
            // Ensure current state is always persisted after restore
            this._saveNavState();

            document.addEventListener("click", () => {
                if (this.state.showStockActionsMenu) {
                    this.state.showStockActionsMenu = false;
                }
                if (this.state.showColDropdown) {
                    this.state.showColDropdown = false;
                }
                if (this.state.approvalsShowColDropdown) {
                    this.state.approvalsShowColDropdown = false;
                }
                if (this.state.stockMovementsShowColDropdown) {
                    this.state.stockMovementsShowColDropdown = false;
                }
                if (this.state.barcodeShowColDropdown) {
                    this.state.barcodeShowColDropdown = false;
                }
                if (this.state.sidebarOpen) {
                    this.state.sidebarOpen = false;
                    this.state.sidebarOpenModule = null;
                }
                if (this.state.spItemSearchIdx !== null) {
                    this.state.spItemSearchIdx = null;
                    this.state.spItemSearchCol = null;
                    this.state.spItemSearchResults = [];
                }
                const wrap = document.querySelector('.tz-doc-tab-additional-wrap');
                if (wrap) wrap.classList.remove('open');
                if (this.state.spTaxDropdownIdx !== null) {
                    this.state.spTaxDropdownIdx = null;
                }
                if (this.state.spExtraTaxDropdownIdx !== null) {
                    this.state.spExtraTaxDropdownIdx = null;
                }
            });
        });
    }

    // ── Data loaders ──────────────────────────────────────────────

    async loadCompany() {
        try {
            const result = await this.rpc("/web/dataset/call_kw", {
                model: "res.company",
                method: "search_read",
                args: [[["id", "=", 1]]],
                kwargs: { fields: ["name"], limit: 1 },
            });
            if (result && result.length) {
                this.state.companyName = result[0].name.toUpperCase();
            }
        } catch (_) {
            this.state.companyName = "YOUR COMPANY";
        }
    }

    async loadItems() {
        this.state.loading = true;
        try {
            const result = await this.rpc("/tranzact/inventory/items", {
                product_type: this.state.filters.product_type,
                store_id: this.state.filters.store_id || null,
                status: this.state.filters.status,
                search_id: this.state.searchId || null,
                search_name: this.state.searchName || null,
                search_category: this.state.searchCategory || null,
                search_type: this.state.searchType || null,
                search_hsn: this.state.searchHsn || null,
                search_location: this.state.searchLocation || null,
                search_vehicle: this.state.searchVehicle || null,
                search_parts: this.state.searchParts || null,
            });
            this.state.items = result.items || [];
            this._applySort();
        } catch (e) {
            this.notification.add("Failed to load items", { type: "danger" });
        }
        this.state.loading = false;
    }

    async loadAnalytics() {
        try {
            const result = await this.rpc("/tranzact/inventory/analytics", {});
            this.state.analytics = result;
            const now = new Date();
            this.state.lastUpdated = now.toLocaleDateString("en-GB") + " " +
                now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
        } catch (_) {}
    }

    async loadStores() {
        try {
            const result = await this.rpc("/tranzact/inventory/stores", {});
            this.state.stores = result.stores || [];
        } catch (_) {}
    }

    async loadCategories() {
        try {
            const result = await this.rpc("/tranzact/inventory/categories", {});
            this.state.categories = result.categories || [];
        } catch (_) {}
    }

    async loadLocations() {
        try {
            const result = await this.rpc("/tranzact/inventory/locations", {});
            this.state.locations = result.locations || [];
        } catch (_) {}
    }

    async loadNextItemId() {
        try {
            const result = await this.rpc("/tranzact/inventory/next_item_id", {});
            this.state.nextItemId = result.next_id;
        } catch (_) {}
    }

    _blankItem() {
        return {
            name: "", product_type: "product", buy_sell_both: "buy",
            uom: "", category_id: "", store_id: "",
            current_stock: 0, default_price: 0,
            hsn_code: "", tax: "",
            min_stock_qty: 0, max_stock_qty: 0,
            location_id: "", vehicle: "", parts_purchased_from: "",
        };
    }

    // ── Tab ────────────────────────────────────────────────────────

    setTab(key) {
        this.state.activeTab = key;
        this.state.currentView = 'list';
        this._saveNavState();
    }

    // ── Navigation state persistence ──────────────────────────────
    _saveNavState() {
        try {
            const payload = {
                view: this.state.currentView,
                activeTab: this.state.activeTab,
                settingsSection: this.state.settingsSection,
                settingsExpandedSections: this.state.settingsExpandedSections,
                spFilterType: this.state.spFilterType || 'all',
            };
            // If on a product detail page, save the item ID so we can restore it
            if (this.state.currentView === 'detail' && this.state.detailItem) {
                payload.detailItemId = this.state.detailItem.id;
                payload.detailTab = this.state.detailTab || 'item_details';
            }
            // If on a network detail page, save the company ID
            if (this.state.currentView === 'networkDetail' && this.state.networkDetailCompany) {
                payload.networkDetailId = this.state.networkDetailCompany.id;
            }
            localStorage.setItem('tz_inv_nav', JSON.stringify(payload));
        } catch(e) {}
    }

    async _restoreNavState() {
        try {
            const raw = localStorage.getItem('tz_inv_nav');
            if (!raw) return;
            const saved = JSON.parse(raw);
            const view = saved.view;

            if (view === 'detail' && saved.detailItemId) {
                // Restore the product detail page
                const result = await this.rpc("/tranzact/inventory/item/detail", { item_id: saved.detailItemId });
                if (result && result.success) {
                    this.state.detailItem = result.item;
                    this.state.detailTab = saved.detailTab || 'item_details';
                    this.state.attachments = [];
                    this.state.currentView = 'detail';
                    this.state.activeTab = 'item_master';
                    await this.loadAttachments();
                } else {
                    // Item no longer exists — fall back to list
                    this.state.currentView = 'list';
                    this.state.activeTab = 'item_master';
                }
            } else if (view === 'settings') {
                this.state.currentView = 'settings';
                if (saved.settingsExpandedSections) {
                    Object.assign(this.state.settingsExpandedSections, saved.settingsExpandedSections);
                }
                this.openSettingsSection(saved.settingsSection || 'users');
            } else if (view === 'salesPurchase') {
                this.state.currentView = 'salesPurchase';
                this.state.spFilterType = saved.spFilterType || 'all';
                await this.loadSpDocuments();
            } else if (view === 'networkDetail' && saved.networkDetailId) {
                this.state.currentView = 'network';
                await this.loadNetworkCompanies();
                await this.loadNetworkTags();
                await this.openNetworkDetail(saved.networkDetailId);
            } else if (view === 'network') {
                this.state.currentView = 'network';
                await this.loadNetworkCompanies();
                await this.loadNetworkTags();
            } else {
                // list view with saved tab (or item_master as default)
                this.state.currentView = 'list';
                const tab = saved.activeTab || 'item_master';
                this.state.activeTab = tab;
                if (tab === 'inventory_approvals') this.loadApprovals();
                else if (tab === 'stock_movement') this.loadStockMovements();
                else if (tab === 'barcode') this.loadBarcodeList();
            }
        } catch(e) {
            // On any error, default to safe state
            this.state.currentView = 'list';
            this.state.activeTab = 'item_master';
        }
    }

    // ── Analytics ──────────────────────────────────────────────────

    async refreshAnalytics() {
        await this.loadAnalytics();
        this.notification.add("Analytics refreshed", { type: "success" });
    }

    async filterByAnalytic(type) {
        if (type === "negative") {
            // show only negative stock — we filter locally for now
            this.state.items = this.state.items.filter(i => i.current_stock < 0);
        } else if (type === "low") {
            await this.loadItems();
            this.state.items = this.state.items.filter(i => i.current_stock < 10);
        } else if (type === "excess") {
            await this.loadItems();
            this.state.items = this.state.items.filter(i => i.current_stock > 100);
        }
    }

    // ── Filters ────────────────────────────────────────────────────

    onProductTypeChange(e) {
        this.state.filters.product_type = e.target.value;
        this.loadItems();
    }

    onStoreChange(e) {
        this.state.filters.store_id = e.target.value;
        this.loadItems();
    }

    onStatusChange(e) {
        this.state.filters.status = e.target.value;
        this.loadItems();
    }

    onSearchId(e) {
        this.state.searchId = e.target.value;
        this.loadItems();
    }

    onSearchName(e) {
        this.state.searchName = e.target.value;
        this.loadItems();
    }

    onSearchCategory(e) {
        this.state.searchCategory = e.target.value;
        this.loadItems();
    }

    onSearchType(e) {
        this.state.searchType = e.target.value;
        this.loadItems();
    }

    onSearchHsn(e) {
        this.state.searchHsn = e.target.value;
        this.loadItems();
    }

    onSearchLocation(e) {
        this.state.searchLocation = e.target.value;
        this.loadItems();
    }

    onSearchVehicle(e) {
        this.state.searchVehicle = e.target.value;
        this.loadItems();
    }

    onSearchParts(e) {
        this.state.searchParts = e.target.value;
        this.loadItems();
    }

    // ── Inventory Approvals ───────────────────────────────────────

    static APPROVAL_COL_KEY = 'tranzact_approval_columns';

    // Fixed columns always visible (never in dropdown):
    //   approval_id, document_type, date
    // Optional columns (in dropdown, hidden by default):
    //   document_number, document_action, approval_status, created_by, action_by, action_date, barcode_added
    APPROVAL_OPTIONAL_COLS = [
        'document_number', 'document_action', 'approval_status',
        'created_by', 'action_by', 'action_date', 'barcode_added',
    ];

    _defaultApprovalColumns() {
        return {
            // Fixed — always true, not toggled
            approval_id: true, document_type: true, date: true,
            // Optional — all OFF by default
            document_number: false, document_action: false, approval_status: false,
            created_by: false, action_by: false, action_date: false, barcode_added: false,
        };
    }

    // Count of optional columns currently ON
    getApprovalOptionalColCount() {
        return this.APPROVAL_OPTIONAL_COLS.filter(k => !!this.state.approvalsVisibleColumns[k]).length;
    }

    // Are ALL optional columns selected?
    approvalsAllSelected() {
        return this.APPROVAL_OPTIONAL_COLS.every(k => !!this.state.approvalsVisibleColumns[k]);
    }

    // Toggle all optional columns ON/OFF
    toggleAllApprovalCols() {
        const newVal = !this.approvalsAllSelected();
        for (const k of this.APPROVAL_OPTIONAL_COLS) {
            this.state.approvalsVisibleColumns[k] = newVal;
        }
        this._saveApprovalColumns();
    }

    _loadApprovalColumns() {
        const defaults = this._defaultApprovalColumns();
        try {
            const saved = localStorage.getItem(InventoryApp.APPROVAL_COL_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                // Only restore optional columns — fixed ones are always true
                const merged = { ...defaults };
                for (const k of this.APPROVAL_OPTIONAL_COLS) {
                    if (k in parsed) merged[k] = !!parsed[k];
                }
                return merged;
            }
        } catch (e) {}
        return defaults;
    }

    _saveApprovalColumns() {
        try { localStorage.setItem(InventoryApp.APPROVAL_COL_KEY, JSON.stringify(this.state.approvalsVisibleColumns)); } catch (e) {}
    }

    async loadApprovals() {
        this.state.approvalsLoading = true;
        try {
            const result = await this.rpc('/tranzact/inventory/approvals', {
                approval_status: this.state.approvalsStatusFilter,
                page: this.state.approvalsPage,
                per_page: this.state.approvalsPerPage,
                sort_field: this.state.approvalsSort.field,
                sort_dir: this.state.approvalsSort.dir,
                search_approval_id: this.state.approvalsSearch.approval_id || null,
                search_document_number: this.state.approvalsSearch.document_number || null,
                search_created_by: this.state.approvalsSearch.created_by || null,
                search_action_by: this.state.approvalsSearch.action_by || null,
            });
            this.state.approvals = result.approvals || [];
            this.state.approvalsTotal = result.total || 0;
        } catch (e) {
            this.state.approvals = [];
        }
        this.state.approvalsLoading = false;
    }

    sortApprovals(field) {
        if (this.state.approvalsSort.field === field) {
            this.state.approvalsSort.dir = this.state.approvalsSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.approvalsSort.field = field;
            this.state.approvalsSort.dir = 'asc';
        }
        this.state.approvalsPage = 1;
        this.loadApprovals();
    }

    getApprovalSortClass(field) {
        if (this.state.approvalsSort.field !== field) return 'tz-sort-arrows';
        return this.state.approvalsSort.dir === 'asc' ? 'tz-sort-arrows active-asc' : 'tz-sort-arrows active-desc';
    }

    // Returns a deterministic avatar background colour from a user name (TranZact-style)
    getAvatarColor(name) {
        const palette = [
            '#1a237e', '#283593', '#1565c0',  // blues / navies
            '#c62828', '#ad1457', '#6a1b9a',  // reds / purples
            '#00695c', '#2e7d32', '#558b2f',  // greens / teals
            '#e65100', '#bf360c', '#4e342e',  // oranges / browns
            '#37474f', '#455a64', '#f57f17',  // grays / amber
        ];
        if (!name) return palette[0];
        let hash = 0;
        for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
        return palette[Math.abs(hash) % palette.length];
    }

    approvalsColVisible(key) { return !!this.state.approvalsVisibleColumns[key]; }

    toggleApprovalCol(key) {
        this.state.approvalsVisibleColumns[key] = !this.state.approvalsVisibleColumns[key];
        this._saveApprovalColumns();
    }

    getApprovalColCount() {
        // Total visible columns (fixed 3 + optional checked)
        return 3 + this.getApprovalOptionalColCount();
    }

    approvalsColspan() { return this.getApprovalColCount(); }

    approvalsTotalPages() { return Math.max(1, Math.ceil(this.state.approvalsTotal / this.state.approvalsPerPage)); }
    approvalsPageStart() { return this.state.approvalsTotal === 0 ? 0 : (this.state.approvalsPage - 1) * this.state.approvalsPerPage + 1; }
    approvalsPageEnd() { return Math.min(this.state.approvalsPage * this.state.approvalsPerPage, this.state.approvalsTotal); }

    approvalsGoPage(p) {
        const max = this.approvalsTotalPages();
        if (p < 1 || p > max) return;
        this.state.approvalsPage = p;
        this.loadApprovals();
    }

    onApprovalsStatusFilter(e) {
        this.state.approvalsStatusFilter = e.target.value;
        this.state.approvalsPage = 1;
        this.loadApprovals();
    }

    onApprovalsSearch(field, e) {
        this.state.approvalsSearch[field] = e.target.value;
        this.state.approvalsPage = 1;
        this.loadApprovals();
    }

    toggleApprovalsColDropdown(ev) {
        ev.stopPropagation();
        this.state.approvalsShowColDropdown = !this.state.approvalsShowColDropdown;
    }

    // ── Barcode Tab ───────────────────────────────────────────────

    BARCODE_OPTIONAL_COLS = ['qty_in','qty_out','qty_consumed','balance_qty','return_qty','created_by','creation_date','manufacturing_date','expiry_date','info1','info2'];

    _defaultBarcodeColumns() {
        return {
            barcode_number: true, approval_doc_number: true, item_id_str: true, item_name: true, // fixed
            qty_in: true, qty_out: true, qty_consumed: true, balance_qty: true, return_qty: true,
            created_by: true, creation_date: true, manufacturing_date: true, expiry_date: true,
            info1: true, info2: true
        };
    }

    _loadBarcodeColumns() {
        try {
            const saved = localStorage.getItem('tranzact_barcode_columns');
            if (saved) {
                const parsed = JSON.parse(saved);
                const defaults = this._defaultBarcodeColumns();
                const result = { barcode_number: true, approval_doc_number: true, item_id_str: true, item_name: true };
                for (const k of this.BARCODE_OPTIONAL_COLS) {
                    result[k] = parsed[k] !== undefined ? !!parsed[k] : true;
                }
                return result;
            }
        } catch (_) {}
        return this._defaultBarcodeColumns();
    }

    _saveBarcodeColumns() {
        localStorage.setItem('tranzact_barcode_columns', JSON.stringify(this.state.barcodeVisibleColumns));
    }

    barcodeColVisible(key) { return !!this.state.barcodeVisibleColumns[key]; }

    toggleBarcodeCol(key) {
        this.state.barcodeVisibleColumns[key] = !this.state.barcodeVisibleColumns[key];
        this._saveBarcodeColumns();
    }

    toggleBarcodeColDropdown(ev) {
        ev.stopPropagation();
        this.state.barcodeShowColDropdown = !this.state.barcodeShowColDropdown;
    }

    barcodeOptionalColCount() {
        return this.BARCODE_OPTIONAL_COLS.filter(k => !!this.state.barcodeVisibleColumns[k]).length;
    }

    barcodeAllSelected() {
        return this.BARCODE_OPTIONAL_COLS.every(k => !!this.state.barcodeVisibleColumns[k]);
    }

    toggleAllBarcodeCols() {
        const newVal = !this.barcodeAllSelected();
        for (const k of this.BARCODE_OPTIONAL_COLS) this.state.barcodeVisibleColumns[k] = newVal;
        this._saveBarcodeColumns();
    }

    async loadBarcodeList() {
        this.state.barcodeListLoading = true;
        try {
            const result = await this.rpc('/tranzact/barcode', {
                page: this.state.barcodeListPage,
                per_page: this.state.barcodeListPerPage,
                sort_field: this.state.barcodeListSort.field,
                sort_dir: this.state.barcodeListSort.dir,
                item_status: this.state.barcodeListItemStatus,
                search_barcode: this.state.barcodeListSearch.barcode || '',
                search_approval_doc: this.state.barcodeListSearch.approval_doc || '',
                search_item_id: this.state.barcodeListSearch.item_id || '',
                search_item_name: this.state.barcodeListSearch.item_name || '',
                search_created_by: this.state.barcodeListSearch.created_by || '',
            });
            this.state.barcodeList = result.records || [];
            this.state.barcodeListTotal = result.total || 0;
        } catch (e) {
            this.state.barcodeList = [];
        }
        this.state.barcodeListLoading = false;
    }

    sortBarcodeList(field) {
        if (this.state.barcodeListSort.field === field) {
            this.state.barcodeListSort.dir = this.state.barcodeListSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.barcodeListSort.field = field;
            this.state.barcodeListSort.dir = 'asc';
        }
        this.state.barcodeListPage = 1;
        this.loadBarcodeList();
    }

    getBcSortClass(field) {
        if (this.state.barcodeListSort.field !== field) return 'tz-sort-arrows';
        return this.state.barcodeListSort.dir === 'asc' ? 'tz-sort-arrows active-asc' : 'tz-sort-arrows active-desc';
    }

    onBcSearch(field, e) {
        this.state.barcodeListSearch[field] = e.target.value;
        this.state.barcodeListPage = 1;
        this.loadBarcodeList();
    }

    bcGoPage(p) {
        const max = this.bcTotalPages();
        if (p < 1 || p > max) return;
        this.state.barcodeListPage = p;
        this.loadBarcodeList();
    }

    bcTotalPages() {
        return Math.max(1, Math.ceil(this.state.barcodeListTotal / this.state.barcodeListPerPage));
    }

    bcPageStart() {
        if (!this.state.barcodeListTotal) return 0;
        return (this.state.barcodeListPage - 1) * this.state.barcodeListPerPage + 1;
    }

    bcPageEnd() {
        return Math.min(this.state.barcodeListPage * this.state.barcodeListPerPage, this.state.barcodeListTotal);
    }

    // ── Global Sidebar ────────────────────────────────────────────

    goHome() {
        this.state.spShowDocForm = false;
        this.state.currentView = 'list';
        this.state.activeTab = 'item_master';
        this.state.sidebarOpen = false;
        this.state.sidebarOpenModule = null;
        this._saveNavState();
        this.loadItems();
    }

    toggleSidebar() {
        this.state.sidebarOpen = !this.state.sidebarOpen;
        if (!this.state.sidebarOpen) {
            this.state.sidebarOpenModule = null;
        }
    }

    closeSidebar() {
        this.state.sidebarOpen = false;
        this.state.sidebarOpenModule = null;
    }

    openSidebarFlyout(module) {
        this.state.sidebarOpenModule = module;
    }

    closeSidebarFlyout() {
        this.state.sidebarOpenModule = null;
    }

    setActiveTab(tab) {
        this.state.spShowDocForm = false;
        this.state.activeTab = tab;
        this.state.currentView = 'list';
        this._saveNavState();
        if (tab === 'inventory_approvals') this.loadApprovals();
        if (tab === 'stock_movement') this.loadStockMovements();
        if (tab === 'barcode') this.loadBarcodeList();
    }

    // ── Stock Movement ────────────────────────────────────────────

    static SM_COL_KEY = 'tranzact_sm_columns';
    SM_OPTIONAL_COLS = ['to_store', 'item_count', 'user', 'movement_type', 'status'];

    _defaultSmColumns() {
        return {
            name: true, from_store: true, date: true,   // fixed (always shown)
            to_store: false, item_count: false, user: false, movement_type: false, status: false
        };
    }

    _loadSmColumns() {
        try {
            const saved = localStorage.getItem('tranzact_sm_columns');
            if (saved) {
                const parsed = JSON.parse(saved);
                const defaults = this._defaultSmColumns();
                // fixed cols always true; optional cols from saved state
                return {
                    name: true, from_store: true, date: true,
                    to_store: !!parsed.to_store,
                    item_count: !!parsed.item_count,
                    user: !!parsed.user,
                    movement_type: !!parsed.movement_type,
                    status: !!parsed.status,
                };
            }
        } catch (_) {}
        return this._defaultSmColumns();
    }

    _saveSmColumns() {
        localStorage.setItem('tranzact_sm_columns', JSON.stringify(this.state.stockMovementsVisibleColumns));
    }

    smColVisible(key) { return !!this.state.stockMovementsVisibleColumns[key]; }

    toggleSmCol(key) {
        this.state.stockMovementsVisibleColumns[key] = !this.state.stockMovementsVisibleColumns[key];
        this._saveSmColumns();
    }

    toggleSmColDropdown(ev) {
        ev.stopPropagation();
        this.state.stockMovementsShowColDropdown = !this.state.stockMovementsShowColDropdown;
    }

    smOptionalColCount() {
        return this.SM_OPTIONAL_COLS.filter(k => !!this.state.stockMovementsVisibleColumns[k]).length;
    }

    smAllSelected() {
        return this.SM_OPTIONAL_COLS.every(k => !!this.state.stockMovementsVisibleColumns[k]);
    }

    toggleAllSmCols() {
        const newVal = !this.smAllSelected();
        for (const k of this.SM_OPTIONAL_COLS) this.state.stockMovementsVisibleColumns[k] = newVal;
        this._saveSmColumns();
    }

    async loadStockMovements() {
        this.state.stockMovementsLoading = true;
        try {
            const result = await this.rpc('/tranzact/stock_movement', {
                page: this.state.stockMovementsPage,
                per_page: this.state.stockMovementsPerPage,
                sort_field: this.state.stockMovementsSort.field,
                sort_dir: this.state.stockMovementsSort.dir,
                movement_type: this.state.stockMovementsMovementType || 'all',
                status: this.state.stockMovementsStatus || 'all',
                search_name: this.state.stockMovementsSearch.name || '',
                search_from_store: this.state.stockMovementsSearch.from_store || '',
                search_to_store: this.state.stockMovementsSearch.to_store || '',
                search_user: this.state.stockMovementsSearch.user || '',
                date_from: this.state.stockMovementsDateFrom || null,
                date_to: this.state.stockMovementsDateTo || null,
            });
            this.state.stockMovements = result.records || [];
            this.state.stockMovementsTotal = result.total || 0;
        } catch (e) {
            this.state.stockMovements = [];
        }
        this.state.stockMovementsLoading = false;
    }

    sortStockMovements(field) {
        if (this.state.stockMovementsSort.field === field) {
            this.state.stockMovementsSort.dir = this.state.stockMovementsSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.stockMovementsSort.field = field;
            this.state.stockMovementsSort.dir = 'asc';
        }
        this.state.stockMovementsPage = 1;
        this.loadStockMovements();
    }

    getSmSortClass(field) {
        if (this.state.stockMovementsSort.field !== field) return 'tz-sort-arrows';
        return this.state.stockMovementsSort.dir === 'asc' ? 'tz-sort-arrows active-asc' : 'tz-sort-arrows active-desc';
    }

    onSmSearch(field, e) {
        this.state.stockMovementsSearch[field] = e.target.value;
        this.state.stockMovementsPage = 1;
        this.loadStockMovements();
    }

    smGoPage(p) {
        const max = this.smTotalPages();
        if (p < 1 || p > max) return;
        this.state.stockMovementsPage = p;
        this.loadStockMovements();
    }

    smTotalPages() {
        return Math.max(1, Math.ceil(this.state.stockMovementsTotal / this.state.stockMovementsPerPage));
    }

    smPageStart() {
        if (!this.state.stockMovementsTotal) return 0;
        return (this.state.stockMovementsPage - 1) * this.state.stockMovementsPerPage + 1;
    }

    smPageEnd() {
        return Math.min(this.state.stockMovementsPage * this.state.stockMovementsPerPage, this.state.stockMovementsTotal);
    }

    smStatusClass(status) {
        const map = { approved: 'tz-sm-badge--approved', pending: 'tz-sm-badge--pending', rejected: 'tz-sm-badge--rejected' };
        return 'tz-sm-badge ' + (map[status] || '');
    }

    smStatusLabel(status) {
        const map = { approved: 'Approved', pending: 'Pending', rejected: 'Rejected' };
        return map[status] || status;
    }

    getSidebarModuleLabel() {
        const labels = {
            home: 'Home', lead: 'Lead Management', sales: 'Sales & Purchase',
            inventory: 'Inventory', production: 'Production', quality: 'Quality Control',
            payments: 'Payments', reports: 'Reports & Intelligence',
            resource: 'Resource Planning', approvals: 'Approvals',
            accounting: 'Accounting Integration', buyers: 'Buyers & Suppliers',
            tasks: 'Task Dashboard', settings: 'Settings',
        };
        return labels[this.state.sidebarOpenModule] || '';
    }

    // ── Show/Hide Columns ─────────────────────────────────────────

    static COL_STORAGE_KEY = 'tranzact_visible_columns';

    /** Default column visibility (all ON) */
    _defaultVisibleColumns() {
        return {
            item_id: true, name: true, category: true, current_stock: true,
            uom: true, default_price: true, regular_buying_price: true,
            wholesale_buying_price: true, regular_selling_price: true,
            mrp: true, dealer_price: true, distributor_price: true,
            buy_sell_both: true,
            hsn_code: true, tax: true, min_stock_qty: true,
            max_stock_qty: true, location: true,
            vehicle: true, parts_purchased_from: true,
        };
    }

    /** Load column prefs from localStorage, falling back to defaults for any missing key */
    _loadVisibleColumns() {
        const defaults = this._defaultVisibleColumns();
        try {
            const saved = localStorage.getItem(InventoryApp.COL_STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                // Merge: use saved value for known keys, default for newly added keys
                const merged = { ...defaults };
                for (const key of Object.keys(defaults)) {
                    if (key in parsed) merged[key] = !!parsed[key];
                }
                return merged;
            }
        } catch (e) { /* ignore parse errors */ }
        return defaults;
    }

    /** Persist current column visibility to localStorage */
    _saveVisibleColumns() {
        try {
            localStorage.setItem(
                InventoryApp.COL_STORAGE_KEY,
                JSON.stringify(this.state.visibleColumns)
            );
        } catch (e) { /* ignore storage errors */ }
    }

    toggleColDropdown(ev) {
        ev.stopPropagation();
        this.state.showColDropdown = !this.state.showColDropdown;
    }

    toggleColumn(key) {
        const col = this.ALL_COLUMNS.find(c => c.key === key);
        if (col && col.fixed) return; // cannot hide fixed columns
        this.state.visibleColumns[key] = !this.state.visibleColumns[key];
        this._saveVisibleColumns(); // persist immediately
    }

    isColVisible(key) {
        return !!this.state.visibleColumns[key];
    }

    getVisibleColCount() {
        return this.ALL_COLUMNS.filter(c => this.state.visibleColumns[c.key]).length;
    }

    // Total colspan = visible data cols + 1 (checkbox) + 1 (actions)
    getColspan() {
        return this.getVisibleColCount() + 2;
    }

    // ── Selection ──────────────────────────────────────────────────

    toggleSelectAll() {
        this.state.selectAll = !this.state.selectAll;
        this.state.selectedItems = this.state.selectAll
            ? this.state.items.map(i => i.id)
            : [];
    }

    toggleSelect(id) {
        const idx = this.state.selectedItems.indexOf(id);
        if (idx === -1) {
            this.state.selectedItems.push(id);
        } else {
            this.state.selectedItems.splice(idx, 1);
        }
        this.state.selectAll = this.state.selectedItems.length === this.state.items.length;
    }

    isSelected(id) {
        return this.state.selectedItems.includes(id);
    }

    // ── Sort ───────────────────────────────────────────────────────

    sortBy(field) {
        if (this.state.sortField === field) {
            this.state.sortDir = this.state.sortDir === "asc" ? "desc" : "asc";
        } else {
            this.state.sortField = field;
            this.state.sortDir = "asc";
        }
        this._applySort();
    }

    _applySort() {
        const { sortField, sortDir } = this.state;
        this.state.items = [...this.state.items].sort((a, b) => {
            let va = (a[sortField] || "").toString().toLowerCase();
            let vb = (b[sortField] || "").toString().toLowerCase();
            if (va < vb) return sortDir === "asc" ? -1 : 1;
            if (va > vb) return sortDir === "asc" ? 1 : -1;
            return 0;
        });
    }

    getSortClass(field) {
        if (this.state.sortField !== field) return "tz-sort-arrows";
        return this.state.sortDir === "asc"
            ? "tz-sort-arrows tz-sort-asc"
            : "tz-sort-arrows tz-sort-desc";
    }

    // ── Add Item ───────────────────────────────────────────────────

    async openAddModal() {
        this.state.newItem = this._blankItem();
        await this.loadNextItemId();
        this.state.showAddModal = true;
    }

    async openAddCategoryInline() {
        const name = prompt("Enter new category name:");
        if (!name || !name.trim()) return;
        try {
            const result = await this.rpc("/tranzact/inventory/category/create", { name: name.trim() });
            await this.loadCategories();
            this.state.newItem.category_id = String(result.id);
            this.notification.add(`Category "${result.name}" created`, { type: "success" });
        } catch (_) {
            this.notification.add("Failed to create category", { type: "danger" });
        }
    }

    closeAddModal() {
        this.state.showAddModal = false;
    }

    async _doCreateItem() {
        const ni = this.state.newItem;
        if (!ni.name.trim()) {
            this.notification.add("Item name is required", { type: "warning" });
            return false;
        }
        try {
            await this.rpc("/tranzact/inventory/item/create", {
                ...ni,
                current_stock: parseFloat(ni.current_stock) || 0,
                default_price: parseFloat(ni.default_price) || 0,
                min_stock_qty: parseFloat(ni.min_stock_qty) || 0,
                max_stock_qty: parseFloat(ni.max_stock_qty) || 0,
                category_id: ni.category_id || null,
                store_id: ni.store_id || null,
            });
            await Promise.all([this.loadItems(), this.loadAnalytics(), this.loadNextItemId()]);
            return true;
        } catch (_) {
            this.notification.add("Failed to create item", { type: "danger" });
            return false;
        }
    }

    async saveNewItem() {
        if (await this._doCreateItem()) {
            this.state.showAddModal = false;
            this.notification.add("Item added successfully", { type: "success" });
        }
    }

    async saveAndAddNew() {
        if (await this._doCreateItem()) {
            this.state.newItem = this._blankItem();
            this.notification.add("Item saved — add another", { type: "success" });
        }
    }

    // ── Detail View ────────────────────────────────────────────────

    async openDetailView(item) {
        try {
            const result = await this.rpc("/tranzact/inventory/item/detail", { item_id: item.id });
            if (result.success) {
                this.state.detailItem = result.item;
                this.state.detailTab = "item_details";
                this.state.attachments = [];
                this.state.activeTab = 'item_master';
                this.state.currentView = "detail";
                this._saveNavState();
                await this.loadAttachments();
            }
        } catch (_) {
            this.notification.add("Failed to load item details", { type: "danger" });
        }
    }

    goBackToList() {
        this.state.currentView = "list";
        this.state.detailItem = null;
        this._saveNavState();
    }

    setDetailTab(tab) {
        this.state.detailTab = tab;
        this.state.detailSection = "primary";
        this._saveNavState();
        if (tab === "item_history") {
            this.state.historyPage = 1;
            this.state.historyFilters = { store_id: "", search_changed_via: "", search_reference: "", search_comment: "" };
            this.loadItemHistory();
        }
        if (tab === "insights") {
            this.loadItemInsights();
        }
        if (tab === "view_batches") {
            this.state.batchPage = 1;
            this.state.batchFilters = { search_barcode: '', search_approval_doc: '', search_created_by: '', search_info1: '', search_info2: '', search_from_store: '', search_to_store: '', search_last_modified_by: '' };
            this.loadItemBatches();
        }
    }

    scrollToSection(section) {
        this.state.detailSection = section;
        const idMap = {
            primary: "primary-item-details",
            stock: "stock-all-units",
            minmax: "min-max-levels",
            attachments: "attachments",
        };
        const el = document.getElementById(idMap[section]);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    formatPrice(val) {
        return (parseFloat(val) || 0).toLocaleString("en-IN", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }

    async duplicateItem() {
        if (!this.state.detailItem) return;
        try {
            const result = await this.rpc("/tranzact/inventory/item/duplicate", {
                item_id: this.state.detailItem.id,
            });
            if (result.success) {
                this.notification.add(`Duplicated as ${result.item_id}`, { type: "success" });
                await this.loadItems();
            }
        } catch (_) {
            this.notification.add("Failed to duplicate item", { type: "danger" });
        }
    }

    async deleteDetailItem() {
        if (!this.state.detailItem) return;
        if (!confirm(`Delete "${this.state.detailItem.name}"? This cannot be undone.`)) return;
        try {
            await this.rpc("/tranzact/inventory/item/delete", { item_id: this.state.detailItem.id });
            this.notification.add("Item deleted", { type: "success" });
            this.goBackToList();
            await Promise.all([this.loadItems(), this.loadAnalytics()]);
        } catch (_) {
            this.notification.add("Failed to delete item", { type: "danger" });
        }
    }

    // ── Edit Basic Item Details ────────────────────────────────────

    printItemLabel() {
        const item = this.state.detailItem;
        if (!item || !item.id) return;
        if (!item.barcode) {
            this.notification.add('Please generate a barcode for this item first.', { type: 'warning' });
            return;
        }
        window.open(`/report/pdf/tranzact_inventory.report_tranzact_item_label/${item.id}`, '_blank');
    }

    async generateBarcode() {
        try {
            const res = await this.rpc('/tranzact/inventory/item/generate_barcode', {
                item_id: this.state.detailItem.id,
            });
            if (res.success) {
                this.state.detailItem.barcode = res.barcode;
                this.notification.add('Barcode generated: ' + res.barcode, { type: 'success' });
            } else {
                this.notification.add(res.error || 'Failed to generate barcode', { type: 'danger' });
            }
        } catch (_) {
            this.notification.add('Failed to generate barcode', { type: 'danger' });
        }
    }

    openEditBasicModal() {
        this.state.editItem = { ...this.state.detailItem, updateBom: false };
        this.state.showEditBasicModal = true;
    }

    closeEditBasicModal() {
        this.state.showEditBasicModal = false;
        this.state.editItem = null;
    }

    async saveEditBasicItem() {
        if (!this.state.editItem.name.trim()) {
            this.notification.add("Item name is required", { type: "warning" });
            return;
        }
        try {
            const ei = this.state.editItem;
            await this.rpc("/tranzact/inventory/item/update", {
                item_id: ei.id,
                name: ei.name,
                product_type: ei.product_type,
                buy_sell_both: ei.buy_sell_both,
                category_id: ei.category_id || null,
                tax: ei.tax || "",
                hsn_code: ei.hsn_code || "",
                location_id: ei.location_id || null,
                vehicle: ei.vehicle || "",
                parts_purchased_from: ei.parts_purchased_from || "",
            });
            this.state.showEditBasicModal = false;
            this.state.editItem = null;
            await this._refreshDetail();
            this.notification.add("Basic details updated", { type: "success" });
        } catch (_) {
            this.notification.add("Failed to update item", { type: "danger" });
        }
    }

    // ── Edit Price Details ─────────────────────────────────────────

    openEditPriceModal() {
        this.state.editItem = { ...this.state.detailItem, sameAsDefault: false };
        this.state.showEditPriceModal = true;
    }

    closeEditPriceModal() {
        this.state.showEditPriceModal = false;
        this.state.editItem = null;
    }

    onSameAsDefault() {
        if (this.state.editItem.sameAsDefault) {
            const dp = parseFloat(this.state.editItem.default_price) || 0;
            this.state.editItem.regular_buying_price = dp;
            this.state.editItem.wholesale_buying_price = dp;
            this.state.editItem.regular_selling_price = dp;
            this.state.editItem.mrp = dp;
            this.state.editItem.dealer_price = dp;
            this.state.editItem.distributor_price = dp;
        }
    }

    async saveEditPriceItem() {
        try {
            const ei = this.state.editItem;
            await this.rpc("/tranzact/inventory/item/update", {
                item_id: ei.id,
                default_price: parseFloat(ei.default_price) || 0,
                regular_buying_price: parseFloat(ei.regular_buying_price) || 0,
                wholesale_buying_price: parseFloat(ei.wholesale_buying_price) || 0,
                regular_selling_price: parseFloat(ei.regular_selling_price) || 0,
                mrp: parseFloat(ei.mrp) || 0,
                dealer_price: parseFloat(ei.dealer_price) || 0,
                distributor_price: parseFloat(ei.distributor_price) || 0,
            });
            this.state.showEditPriceModal = false;
            this.state.editItem = null;
            await this._refreshDetail();
            this.notification.add("Prices updated", { type: "success" });
        } catch (_) {
            this.notification.add("Failed to update prices", { type: "danger" });
        }
    }

    // ── Attachments ────────────────────────────────────────────────

    async loadAttachments() {
        if (!this.state.detailItem) return;
        try {
            const result = await this.rpc("/tranzact/inventory/item/attachments", {
                item_id: this.state.detailItem.id,
            });
            this.state.attachments = result.attachments || [];
        } catch (_) {}
    }

    openUploadModal() {
        this.state.pendingFiles = [];
        this.state.isDragging = false;
        this.state.showUploadModal = true;
    }

    closeUploadModal() {
        this.state.showUploadModal = false;
        this.state.pendingFiles = [];
    }

    triggerFileInput(e) {
        const input = e.currentTarget.querySelector(".tz-file-input");
        if (input) input.click();
    }

    onDragOver(e) {
        e.preventDefault();
        this.state.isDragging = true;
    }

    onDragLeave() {
        this.state.isDragging = false;
    }

    onDrop(e) {
        e.preventDefault();
        this.state.isDragging = false;
        this._addFiles(e.dataTransfer.files);
    }

    onFileSelect(e) {
        this._addFiles(e.target.files);
        e.target.value = "";
    }

    _addFiles(fileList) {
        const MAX = 6;
        const MAX_SIZE = 5 * 1024 * 1024;
        for (const file of fileList) {
            if (this.state.pendingFiles.length >= MAX) {
                this.notification.add("Maximum 6 files allowed", { type: "warning" });
                break;
            }
            if (file.size > MAX_SIZE) {
                this.notification.add(`${file.name} exceeds 5 MB limit`, { type: "warning" });
                continue;
            }
            const ext = file.name.includes(".") ? file.name.rsplit ? file.name.rsplit(".", 1)[1].toUpperCase()
                : file.name.split(".").pop().toUpperCase() : "FILE";
            this.state.pendingFiles.push({
                file,
                name: file.name,
                ext: file.name.split(".").pop().toUpperCase(),
                sizeLabel: this._fmtSize(file.size),
            });
        }
    }

    _fmtSize(bytes) {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    }

    removePendingFile(idx) {
        this.state.pendingFiles.splice(idx, 1);
    }

    async saveAttachments() {
        if (!this.state.pendingFiles.length) {
            this.notification.add("Please select at least one file", { type: "warning" });
            return;
        }
        this.state.uploading = true;
        try {
            for (const pf of this.state.pendingFiles) {
                const b64 = await this._toBase64(pf.file);
                await this.rpc("/tranzact/inventory/item/attachment/upload", {
                    item_id: this.state.detailItem.id,
                    filename: pf.name,
                    data: b64,
                    mimetype: pf.file.type || "application/octet-stream",
                });
            }
            this.state.showUploadModal = false;
            this.state.pendingFiles = [];
            await this.loadAttachments();
            this.notification.add("Attachments uploaded", { type: "success" });
        } catch (_) {
            this.notification.add("Upload failed", { type: "danger" });
        }
        this.state.uploading = false;
    }

    _toBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    toggleStockActionsMenu(ev) {
        ev.stopPropagation();
        this.state.showStockActionsMenu = !this.state.showStockActionsMenu;
    }

    closeStockActionsMenu() {
        this.state.showStockActionsMenu = false;
    }

    openAddReduceModal(rowItem = null) {
        this.state.showStockActionsMenu = false;
        this.state.sidebarOpen = false;
        this.state.sidebarOpenModule = null;
        // Accept item from table row click OR fall back to detailItem
        const item = rowItem || this.state.detailItem;
        this.state.addReduceRowItem = rowItem || null;
        this.state.addReduceForm = {
            action: 'add', quantity: '', store_id: '',
            uom: item?.uom || '', comment: '',
            selectedItemId: item?.id || '',
        };
        this.state.showAddReduceModal = true;
    }

    onAddReduceItemChange(ev) {
        const id = parseInt(ev.target.value);
        const item = this.state.items.find(i => i.id === id);
        if (item) {
            this.state.addReduceForm.selectedItemId = id;
            this.state.addReduceForm.uom = item.uom || '';
        } else {
            this.state.addReduceForm.selectedItemId = '';
        }
    }

    onAddReduceStoreChange(ev) {
        this.state.addReduceForm.store_id = ev.target.value;
    }

    getAddReduceItem() {
        if (this.state.detailItem) return this.state.detailItem;
        const id = parseInt(this.state.addReduceForm.selectedItemId);
        return this.state.items.find(i => i.id === id) || null;
    }

    calcFinalQty() {
        const item = this.getAddReduceItem();
        if (!item) return 0;
        const current = item.current_stock;
        const change = parseFloat(this.state.addReduceForm.quantity) || 0;
        return this.state.addReduceForm.action === 'add' ? current + change : current - change;
    }

    closeAddReduceModal() {
        this.state.showAddReduceModal = false;
        this.state.addReduceRowItem = null;
    }

    _hideOdooChrome() {
        // Inject a <style> tag directly — bypasses all asset/service-worker cache
        if (!document.getElementById('tz-chrome-hide-style')) {
            const style = document.createElement('style');
            style.id = 'tz-chrome-hide-style';
            style.textContent = `
                .o_main_navbar, nav.o_main_navbar,
                .o_control_panel, .o_cp_top, .o_cp_bottom,
                .mk_apps_sidebar_panel {
                    display: none !important;
                }
                .o_web_client { padding-top: 0 !important; }
                .o_action_manager, .o_action { height: 100vh !important; }
            `;
            document.head.appendChild(style);
        }
        // Also directly hide via inline style for immediate effect
        const selectors = [
            '.o_main_navbar', 'nav.o_main_navbar',
            '.o_control_panel', '.o_cp_top', '.o_cp_bottom',
            '.mk_apps_sidebar_panel',
        ];
        selectors.forEach(sel => {
            document.querySelectorAll(sel).forEach(el => {
                el.style.setProperty('display', 'none', 'important');
            });
        });
        const webClient = document.querySelector('.o_web_client');
        if (webClient) webClient.style.setProperty('padding-top', '0', 'important');
    }

    showToast(msg, type = 'success') {
        this.state.toastMsg     = msg;
        this.state.toastType    = type;
        this.state.toastVisible = true;
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => { this.state.toastVisible = false; }, 4000);
    }

    dismissToast() {
        this.state.toastVisible = false;
        clearTimeout(this._toastTimer);
    }

    async saveAddReduce() {
        const form = this.state.addReduceForm;
        const item = this.getAddReduceItem();
        if (!item) {
            this.notification.add("Please select an item first", { type: "warning" });
            return;
        }
        if (!form.quantity || parseFloat(form.quantity) <= 0) {
            this.notification.add("Please enter a valid quantity", { type: "warning" });
            return;
        }
        const qty = parseFloat(form.quantity);
        const prev = item.current_stock;
        const change = form.action === 'add' ? qty : -qty;
        const newQty = prev + change;

        try {
            await this.rpc("/tranzact/inventory/item/update", {
                item_id: item.id,
                current_stock: newQty,
            });
            await this.rpc("/tranzact/inventory/item/history/create", {
                item_id: item.id,
                changed_via: form.action === 'add' ? 'Stock Addition' : 'Stock Reduction',
                reference: '',
                previous_qty: prev,
                change_qty: change,
                new_qty: newQty,
                transaction_price: item.default_price,
                stock_valuation_price: item.default_price,
                comment: form.comment || '',
                store_id: form.store_id ? parseInt(form.store_id) : null,
                uom: item.uom,
            });
            this.state.showAddReduceModal = false;
            if (this.state.currentView === 'detail') {
                await this._refreshDetail();
            } else {
                await this.loadItems();
            }
            this.notification.add("Stock updated successfully", { type: "success" });
        } catch (_) {
            this.notification.add("Failed to update stock", { type: "danger" });
        }
    }

    async openSetMinMaxModal() {
        this.state.showStockActionsMenu = false;
        const item = this.state.detailItem;
        this.state.setMinMaxForm = {
            min_stock_qty: item.min_stock_qty,
            max_stock_qty: item.max_stock_qty,
            store_levels: [],
        };
        this.state.showSetMinMaxModal = true;
        try {
            const result = await this.rpc("/tranzact/inventory/item/store_levels", { item_id: item.id });
            this.state.setMinMaxForm.store_levels = result.store_levels;
        } catch (_) {}
    }

    closeSetMinMaxModal() {
        this.state.showSetMinMaxModal = false;
    }

    async saveSetMinMax() {
        const form = this.state.setMinMaxForm;
        try {
            await this.rpc("/tranzact/inventory/item/store_levels/save", {
                item_id: this.state.detailItem.id,
                overall_min: parseFloat(form.min_stock_qty) || 0,
                overall_max: parseFloat(form.max_stock_qty) || 0,
                store_levels: form.store_levels.map(sl => ({
                    store_id: sl.store_id,
                    min_qty: parseFloat(sl.min_qty) || 0,
                    max_qty: parseFloat(sl.max_qty) || 0,
                })),
            });
            this.state.showSetMinMaxModal = false;
            await this._refreshDetail();
            this.notification.add("Stock levels updated", { type: "success" });
        } catch (_) {
            this.notification.add("Failed to update stock levels", { type: "danger" });
        }
    }

    async loadItemInsights() {
        if (!this.state.detailItem) return;
        try {
            const result = await this.rpc("/tranzact/inventory/item/insights", { item_id: this.state.detailItem.id });
            this.state.insightsPurchase = result.purchase;
            this.state.insightsSales = result.sales;
        } catch (_) {
            this.notification.add("Failed to load insights", { type: "danger" });
        }
    }

    async loadItemBatches() {
        if (!this.state.detailItem) return;
        try {
            const f = this.state.batchFilters;
            const result = await this.rpc("/tranzact/inventory/item/batches", {
                item_id: this.state.detailItem.id,
                search_barcode: f.search_barcode || null,
                search_approval_doc: f.search_approval_doc || null,
                search_created_by: f.search_created_by || null,
                search_info1: f.search_info1 || null,
                search_info2: f.search_info2 || null,
                search_from_store: f.search_from_store || null,
                search_to_store: f.search_to_store || null,
                search_last_modified_by: f.search_last_modified_by || null,
                sort_field: this.state.batchSortField,
                sort_dir: this.state.batchSortDir,
                page: this.state.batchPage,
                per_page: this.state.batchPerPage,
            });
            this.state.batchRecords = result.records;
            this.state.batchTotal = result.total;
        } catch (_) {
            this.notification.add("Failed to load batches", { type: "danger" });
        }
    }

    sortBatchBy(field) {
        if (this.state.batchSortField === field) {
            this.state.batchSortDir = this.state.batchSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.batchSortField = field;
            this.state.batchSortDir = 'asc';
        }
        this.state.batchPage = 1;
        this.loadItemBatches();
    }

    batchTotalPages() {
        return Math.max(1, Math.ceil(this.state.batchTotal / this.state.batchPerPage));
    }

    batchRangeStart() {
        if (this.state.batchTotal === 0) return 0;
        return (this.state.batchPage - 1) * this.state.batchPerPage + 1;
    }

    batchRangeEnd() {
        return Math.min(this.state.batchPage * this.state.batchPerPage, this.state.batchTotal);
    }

    batchFirstPage() { if (this.state.batchPage > 1) { this.state.batchPage = 1; this.loadItemBatches(); } }
    batchPrevPage()  { if (this.state.batchPage > 1) { this.state.batchPage--; this.loadItemBatches(); } }
    batchNextPage()  { if (this.state.batchPage < this.batchTotalPages()) { this.state.batchPage++; this.loadItemBatches(); } }
    batchLastPage()  { const l = this.batchTotalPages(); if (this.state.batchPage < l) { this.state.batchPage = l; this.loadItemBatches(); } }

    async loadItemHistory() {
        if (!this.state.detailItem) return;
        try {
            const f = this.state.historyFilters;
            const result = await this.rpc("/tranzact/inventory/item/history", {
                item_id: this.state.detailItem.id,
                store_id: f.store_id || null,
                search_changed_via: f.search_changed_via || null,
                search_reference: f.search_reference || null,
                search_comment: f.search_comment || null,
                page: this.state.historyPage,
                per_page: this.state.historyPerPage,
            });
            this.state.historyRecords = result.records;
            this.state.historyTotal = result.total;
        } catch (_) {
            this.notification.add("Failed to load item history", { type: "danger" });
        }
    }

    onHistoryStoreChange(ev) {
        this.state.historyFilters.store_id = ev.target.value;
        this.state.historyPage = 1;
        this.loadItemHistory();
    }

    onHistoryPerPageChange(ev) {
        this.state.historyPerPage = parseInt(ev.target.value);
        this.state.historyPage = 1;
        this.loadItemHistory();
    }

    historyTotalPages() {
        return Math.max(1, Math.ceil(this.state.historyTotal / this.state.historyPerPage));
    }

    historyRangeStart() {
        if (this.state.historyTotal === 0) return 0;
        return (this.state.historyPage - 1) * this.state.historyPerPage + 1;
    }

    historyRangeEnd() {
        return Math.min(this.state.historyPage * this.state.historyPerPage, this.state.historyTotal);
    }

    historyFirstPage() {
        if (this.state.historyPage === 1) return;
        this.state.historyPage = 1;
        this.loadItemHistory();
    }

    historyPrevPage() {
        if (this.state.historyPage <= 1) return;
        this.state.historyPage--;
        this.loadItemHistory();
    }

    historyNextPage() {
        if (this.state.historyPage >= this.historyTotalPages()) return;
        this.state.historyPage++;
        this.loadItemHistory();
    }

    historyLastPage() {
        const last = this.historyTotalPages();
        if (this.state.historyPage === last) return;
        this.state.historyPage = last;
        this.loadItemHistory();
    }

    viewAttachment(att) {
        window.open(att.view_url, '_blank');
    }

    confirmDeleteAttachment(attId) {
        this.state.deleteAttachConfirm = attId;
    }

    async deleteAttachment(attId) {
        this.state.deleteAttachConfirm = null;
        try {
            await this.rpc("/tranzact/inventory/item/attachment/delete", { attachment_id: attId });
            await this.loadAttachments();
            this.showToast("Attachment deleted successfully", "success");
        } catch (_) {
            this.showToast("Failed to delete attachment", "error");
        }
    }

    async _refreshDetail() {
        await this.loadItems();
        if (this.state.currentView === "detail" && this.state.detailItem) {
            const result = await this.rpc("/tranzact/inventory/item/detail", {
                item_id: this.state.detailItem.id,
            });
            if (result.success) this.state.detailItem = result.item;
        }
    }

    // ── Edit Item (list row edit button) ──────────────────────────

    openEditModal(item) {
        const src = item || this.state.detailItem;
        this.state.editItem = { ...src };
        this.state.showEditBasicModal = true;
    }

    closeEditModal() {
        this.state.showEditModal = false;
        this.state.editItem = null;
    }

    async saveEditItem() {
        if (!this.state.editItem.name.trim()) {
            this.notification.add("Item name is required", { type: "warning" });
            return;
        }
        try {
            const ei = this.state.editItem;
            await this.rpc("/tranzact/inventory/item/update", {
                item_id: ei.id,
                name: ei.name,
                product_type: ei.product_type,
                buy_sell_both: ei.buy_sell_both,
                uom: ei.uom,
                status: ei.status,
                hsn_code: ei.hsn_code || "",
                tax: ei.tax || "",
                current_stock: parseFloat(ei.current_stock) || 0,
                default_price: parseFloat(ei.default_price) || 0,
                min_stock_qty: parseFloat(ei.min_stock_qty) || 0,
                max_stock_qty: parseFloat(ei.max_stock_qty) || 0,
                location_id: ei.location_id || null,
                vehicle: ei.vehicle || "",
                parts_purchased_from: ei.parts_purchased_from || "",
            });
            this.state.showEditModal = false;
            this.state.editItem = null;
            await this.loadItems();
            // refresh detail view if open
            if (this.state.currentView === "detail" && this.state.detailItem) {
                const result = await this.rpc("/tranzact/inventory/item/detail", {
                    item_id: this.state.detailItem.id,
                });
                if (result.success) this.state.detailItem = result.item;
            }
            this.notification.add("Item updated", { type: "success" });
        } catch (e) {
            this.notification.add("Failed to update item", { type: "danger" });
        }
    }

    // ── Delete Item ────────────────────────────────────────────────

    async deleteItem(id, itemId) {
        if (!confirm(`Delete item "${itemId}"? This cannot be undone.`)) return;
        try {
            await this.rpc("/tranzact/inventory/item/delete", { item_id: id });
            await Promise.all([this.loadItems(), this.loadAnalytics()]);
            this.notification.add("Item deleted", { type: "success" });
        } catch (e) {
            this.notification.add("Failed to delete item", { type: "danger" });
        }
    }

    // ── Settings ──────────────────────────────────────────────────

    openSettings(section = 'users') {
        this.state.spShowDocForm = false;
        this.state.currentView = 'settings';
        this.state.settingsSection = section;
        this.state.sidebarOpen = false;
        this.state.sidebarOpenModule = null;
        if (section === 'users') this.loadSettingsUsers();
        else if (section === 'teams') this.loadSettingsTeams();
        else if (section === 'billing_address' || section === 'delivery_location') this.loadSettingsAddresses(section);
        this._saveNavState();
    }

    openSettingsSection(section) {
        this.state.settingsSection = section;
        this._saveNavState();
        if (section === 'users') this.loadSettingsUsers();
        else if (section === 'teams') this.loadSettingsTeams();
        else if (section === 'billing_address' || section === 'delivery_location') this.loadSettingsAddresses(section);
        else if (section === 'my_permissions') this.loadSettingsPermissions();
        else if (section === 'alerts_preferences') this.initAlerts();
        else if (section === 'bank_details') this.loadBankDetails();
        else if (section === 'payment_terms') this.loadPaymentTerms();
        else if (section === 'split_options')   this.loadSplitOptions();
        else if (section === 'tax_options')     this.loadTaxOptions();
        else if (section === 'inv_stores')      this.loadInvStores();
        else if (section === 'inv_locations')   this.loadInvLocations();
        else if (section === 'doc_number_format') { this.loadDocSeries(); this.loadInvLocations(); }
        else if (section === 'inv_uom') this.loadUomList();
    }

    // ── Alerts & Preferences ─────────────────────────────────────
    static ALERT_ITEMS = [
        { key: 'min_stock',          label: 'Minimum Stock Level',                                                                   hasScope: false },
        { key: 'max_stock',          label: 'Maximum Stock Level',                                                                   hasScope: false },
        { key: 'overdue_so',         label: 'Overdue Sales Order',                                                                   hasScope: true  },
        { key: 'overdue_po',         label: 'Overdue Purchase, Service and Sub-Contract Order',                                     hasScope: true  },
        { key: 'overdue_payable',    label: 'Overdue Payable',                                                                       hasScope: true  },
        { key: 'overdue_receivable', label: 'Overdue Receivable',                                                                    hasScope: true  },
        { key: 'pend_inv_approval',  label: 'Pending Inventory Approval',                                                           hasScope: true  },
        { key: 'pend_doc_approval',  label: 'Pending Document Approval',                                                            hasScope: true  },
        { key: 'pend_fg_testing',    label: 'Pending FG Testing',                                                                   hasScope: true  },
        { key: 'prod_complete',      label: 'Production Process Complete',                                                          hasScope: true  },
        { key: 'oc_price_low',       label: 'OC Item Price less than Item Master Default Price',                                    hasScope: true  },
        { key: 'po_price_high',      label: 'PO Item Price greater than Item Master Default Price',                                 hasScope: true  },
        { key: 'price_diff_inv_oc',  label: 'Price difference between Invoice and OC Item(s)',                                     hasScope: true  },
        { key: 'price_diff_po_sup',  label: 'Price difference between Previous and Current PO Item(s) : Supplier-wise',            hasScope: true  },
        { key: 'price_diff_po_all',  label: 'Price difference between Previous and Current PO Item(s) : Across all suppliers',     hasScope: true  },
        { key: 'price_diff_pur_inv', label: 'Price difference between Purchase Invoice and PO/SO Item(s)',                         hasScope: true  },
        { key: 'item_total_diff',    label: 'Item total difference between Purchase Invoice and PO/SO (Total Amount Before Tax)',  hasScope: true  },
        { key: 'po_indent_qty',      label: 'PO vs Indent Quantity Difference',                                                     hasScope: false },
        { key: 'barcode_expiry',     label: 'Barcode Expiry for Items',                                                             hasScope: true  },
        { key: 'wo_stage_open',      label: 'List of Work Orders Where Process Stage Open',                                        hasScope: true  },
        { key: 'mismatch_pur_inv',   label: 'Mismatch between Purchase Invoice and PO/SO Quantity',                                hasScope: true  },
        { key: 'mismatch_inward_po', label: 'Mismatch between Inward and PO Quantity',                                             hasScope: true  },
        { key: 'next_action_sq',     label: 'Next Action Date for SQ/SE Documents',                                                hasScope: true  },
        { key: 'due_tasks',          label: 'Due Tasks',                                                                            hasScope: false },
    ];

    initAlerts() {
        for (const item of InventoryApp.ALERT_ITEMS) {
            if (!this.state.alertsData[item.key]) {
                this.state.alertsData[item.key] = { enabled: false, scope: 'all', frequency: 'daily' };
            }
        }
    }

    getAlertItems() {
        return InventoryApp.ALERT_ITEMS;
    }

    toggleAlert(key) {
        if (this.state.alertsData[key]) {
            this.state.alertsData[key].enabled = !this.state.alertsData[key].enabled;
        }
    }

    saveAlerts() {
        // Placeholder — would POST to server in a real implementation
        console.log('Alerts saved', this.state.alertsData);
    }

    // ── Bank Details ─────────────────────────────────────────────────────────
    async loadBankDetails() {
        try {
            const res = await this.rpc('/tranzact/settings/bank_details', {
                page: this.state.bankPage,
                per_page: parseInt(this.state.bankPerPage),
                sort_field: this.state.bankSortCfg.field,
                sort_asc: this.state.bankSortCfg.asc,
                ...this.state.bankSearch,
            });
            this.state.bankDetails = res.records || [];
            this.state.bankTotal   = res.total || 0;
        } catch(e) { this.state.bankDetails = []; }
    }

    doBankSort(field) {
        if (this.state.bankSortCfg.field === field) {
            this.state.bankSortCfg.asc = !this.state.bankSortCfg.asc;
        } else {
            this.state.bankSortCfg.field = field;
            this.state.bankSortCfg.asc   = true;
        }
        this.state.bankPage = 1;
        this.loadBankDetails();
    }

    bankGoPage(p) {
        const max = this.bankTotalPages();
        this.state.bankPage = Math.max(1, Math.min(p, max));
        this.loadBankDetails();
    }

    bankTotalPages() {
        const pp = parseInt(this.state.bankPerPage, 10) || 7;
        return Math.max(1, Math.ceil(this.state.bankTotal / pp));
    }

    bankRowStart() {
        const pp = parseInt(this.state.bankPerPage, 10) || 7;
        return (this.state.bankPage - 1) * pp + 1;
    }

    bankRowEnd() {
        const pp = parseInt(this.state.bankPerPage, 10) || 7;
        return Math.min(this.state.bankPage * pp, this.state.bankTotal);
    }

    toggleBankMenu(id) {
        this.state.bankMenuOpen = this.state.bankMenuOpen === id ? null : id;
    }

    openAddBankModal() {
        this.state.bankNewRecord = { ac_name: '', ac_number: '', bank_name: '', branch: '', swift_code: '', ifsc: '', micr: '', address: '', is_default: false };
        this.state.bankAddError  = '';
        this.state.bankAddModal  = true;
    }

    closeAddBankModal() { this.state.bankAddModal = false; }

    async submitAddBank() {
        const r = this.state.bankNewRecord;
        if (!r.bank_name || !r.ac_name || !r.ac_number || !r.branch || !r.ifsc) {
            this.state.bankAddError = 'Bank Name, Account Name, Account No, Branch and IFSC are required.';
            return;
        }
        try {
            const res = await this.rpc('/tranzact/settings/bank_details/create', { ...this.state.bankNewRecord });
            if (res.success) {
                this.state.bankAddModal = false;
                this.state.bankPage     = 1;
                await this.loadBankDetails();
            } else {
                this.state.bankAddError = res.error || 'Failed to add.';
            }
        } catch(e) { this.state.bankAddError = 'An error occurred.'; }
    }

    async deleteBankDetail(id) {
        if (!confirm('Delete this bank detail?')) return;
        this.state.bankMenuOpen = null;
        await this.rpc('/tranzact/settings/bank_details/delete', { bank_detail_id: id });
        await this.loadBankDetails();
    }

    // ── Payment Terms ─────────────────────────────────────────────────────────
    async loadPaymentTerms() {
        try {
            const res = await this.rpc('/tranzact/settings/payment_terms', {
                page: this.state.ptPage, per_page: parseInt(this.state.ptPerPage),
                sort_field: this.state.ptSortCfg.field, sort_asc: this.state.ptSortCfg.asc,
                ...this.state.ptSearch,
            });
            this.state.ptList  = res.records || [];
            this.state.ptTotal = res.total   || 0;
        } catch(e) { this.state.ptList = []; }
    }

    doPtSort(field) {
        if (this.state.ptSortCfg.field === field) this.state.ptSortCfg.asc = !this.state.ptSortCfg.asc;
        else { this.state.ptSortCfg.field = field; this.state.ptSortCfg.asc = true; }
        this.state.ptPage = 1; this.loadPaymentTerms();
    }

    ptTotalPages() { return Math.max(1, Math.ceil(this.state.ptTotal / (parseInt(this.state.ptPerPage, 10) || 7))); }
    ptRowStart()   { const pp = parseInt(this.state.ptPerPage, 10) || 7; return (this.state.ptPage - 1) * pp + 1; }
    ptRowEnd()     { const pp = parseInt(this.state.ptPerPage, 10) || 7; return Math.min(this.state.ptPage * pp, this.state.ptTotal); }

    ptGoPage(p) {
        this.state.ptPage = Math.max(1, Math.min(p, this.ptTotalPages()));
        this.loadPaymentTerms();
    }

    togglePtMenu(id) { this.state.ptMenuOpen = this.state.ptMenuOpen === id ? null : id; }

    openAddPaymentTermModal() {
        this.state.ptNewRecord = { name: '', description: '', days: '' };
        this.state.ptAddError  = '';
        this.state.ptAddModal  = true;
    }
    closePtModal() { this.state.ptAddModal = false; }

    async submitAddPaymentTerm() {
        if (!this.state.ptNewRecord.name) { this.state.ptAddError = 'Term Name is required.'; return; }
        try {
            const res = await this.rpc('/tranzact/settings/payment_terms/create', {
                name: this.state.ptNewRecord.name,
                description: this.state.ptNewRecord.description,
                days: this.state.ptNewRecord.days || 0,
            });
            if (res.success) { this.state.ptAddModal = false; this.state.ptPage = 1; await this.loadPaymentTerms(); }
            else this.state.ptAddError = res.error || 'Failed.';
        } catch(e) { this.state.ptAddError = 'An error occurred.'; }
    }

    openEditPtModal(pt) {
        this.state.ptMenuOpen  = null;
        this.state.ptEditRecord = { id: pt.id, name: pt.name, description: pt.description || '', days: pt.days || '' };
        this.state.ptEditError  = '';
        this.state.ptEditModal  = true;
    }
    closeEditPtModal() { this.state.ptEditModal = false; }

    async submitEditPt() {
        if (!this.state.ptEditRecord.name) { this.state.ptEditError = 'Term Name is required.'; return; }
        try {
            const res = await this.rpc('/tranzact/settings/payment_terms/update', {
                payment_term_id: this.state.ptEditRecord.id,
                name: this.state.ptEditRecord.name,
                description: this.state.ptEditRecord.description,
                days: this.state.ptEditRecord.days || 0,
            });
            if (res.success) { this.state.ptEditModal = false; await this.loadPaymentTerms(); }
            else this.state.ptEditError = res.error || 'Failed.';
        } catch(e) { this.state.ptEditError = 'An error occurred.'; }
    }

    confirmDeletePt(id) {
        this.state.ptMenuOpen      = null;
        this.state.ptDeleteConfirm = id;
    }

    async deletePaymentTerm(id) {
        this.state.ptDeleteConfirm = null;
        await this.rpc('/tranzact/settings/payment_terms/delete', { payment_term_id: id });
        await this.loadPaymentTerms();
    }

    // ── Split Options ────────────────────────────────────────────
    async loadSplitOptions() {
        try {
            const res = await this.rpc('/tranzact/settings/split_options', {
                page:            this.state.soPage,
                per_page:        this.state.soPerPage,
                sort_field:      this.state.soSortCfg.field,
                sort_asc:        this.state.soSortCfg.asc,
                search_name:       this.state.soSearch.name,
                search_created_by: this.state.soSearch.created_by,
            });
            this.state.soList  = res.records || [];
            this.state.soTotal = res.total   || 0;
        } catch(e) { this.state.soList = []; this.state.soTotal = 0; }
    }

    doSoSort(field) {
        if (this.state.soSortCfg.field === field) this.state.soSortCfg.asc = !this.state.soSortCfg.asc;
        else { this.state.soSortCfg.field = field; this.state.soSortCfg.asc = true; }
        this.state.soPage = 1;
        this.loadSplitOptions();
    }

    soTotalPages() { return Math.max(1, Math.ceil(this.state.soTotal / parseInt(this.state.soPerPage))); }
    soRowStart()   { return this.state.soTotal === 0 ? 0 : (this.state.soPage - 1) * parseInt(this.state.soPerPage) + 1; }
    soRowEnd()     { return Math.min(this.state.soPage * parseInt(this.state.soPerPage), this.state.soTotal); }

    soGoPage(p) {
        const max = this.soTotalPages();
        this.state.soPage = Math.max(1, Math.min(p, max));
        this.loadSplitOptions();
    }

    openAddSoModal()  { this.state.soNewRecord = { name: '' }; this.state.soAddError = ''; this.state.soAddModal = true; }
    closeAddSoModal() { this.state.soAddModal = false; }

    async submitAddSo() {
        if (!this.state.soNewRecord.name.trim()) { this.state.soAddError = 'Name is required.'; return; }
        try {
            const res = await this.rpc('/tranzact/settings/split_options/create', { name: this.state.soNewRecord.name });
            if (res.success) { this.state.soAddModal = false; await this.loadSplitOptions(); }
            else this.state.soAddError = res.error || 'Failed to save.';
        } catch(e) { this.state.soAddError = 'An error occurred.'; }
    }

    confirmDeleteSo(id) { this.state.soDeleteConfirm = id; }

    async deleteSplitOption(id) {
        this.state.soDeleteConfirm = null;
        await this.rpc('/tranzact/settings/split_options/delete', { split_option_id: id });
        await this.loadSplitOptions();
    }

    // ── Unit of Measurement ──────────────────────────────────────
    async loadUomList() {
        try {
            const res = await this.rpc('/tranzact/uom/list', {
                page: this.state.uomPage,
                per_page: this.state.uomPerPage,
                sort_field: this.state.uomSortField,
                sort_dir: this.state.uomSortDir,
                search_name: this.state.uomSearch.name || '',
                search_eway: this.state.uomSearch.eway_bill_uom || '',
                search_desc: this.state.uomSearch.description || '',
            });
            this.state.uomList = res.records || [];
            this.state.uomTotal = res.total || 0;
        } catch(e) { this.state.uomList = []; }
    }

    doUomSort(field) {
        if (this.state.uomSortField === field) {
            this.state.uomSortDir = this.state.uomSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.uomSortField = field;
            this.state.uomSortDir = 'asc';
        }
        this.state.uomPage = 1;
        this.loadUomList();
    }

    uomTotalPages() { return Math.max(1, Math.ceil(this.state.uomTotal / parseInt(this.state.uomPerPage))); }
    uomRowStart() { return this.state.uomTotal === 0 ? 0 : (this.state.uomPage - 1) * parseInt(this.state.uomPerPage) + 1; }
    uomRowEnd() { return Math.min(this.state.uomPage * parseInt(this.state.uomPerPage), this.state.uomTotal); }

    uomGoPage(p) {
        const max = this.uomTotalPages();
        if (p < 1 || p > max) return;
        this.state.uomPage = p;
        this.loadUomList();
    }

    openAddUomModal() {
        this.state.uomNewRecord = { name: '', eway_bill_uom: '', description: '' };
        this.state.uomAddError = '';
        this.state.uomAddModal = true;
    }

    closeAddUomModal() { this.state.uomAddModal = false; }

    async saveUom() {
        const r = this.state.uomNewRecord;
        if (!r.name.trim()) { this.state.uomAddError = 'Unit Name is required'; return; }
        try {
            const res = await this.rpc('/tranzact/uom/create', {
                name: r.name, eway_bill_uom: r.eway_bill_uom, description: r.description,
            });
            if (res.success) {
                this.state.uomAddModal = false;
                await this.loadUomList();
            } else {
                this.state.uomAddError = res.error || 'Failed to save';
            }
        } catch(e) { this.state.uomAddError = 'Failed to save'; }
    }

    openEditUomModal(rec) {
        this.state.uomEditRecord = { id: rec.id, name: rec.name, eway_bill_uom: rec.eway_bill_uom || '', description: rec.description || '' };
        this.state.uomEditError = '';
        this.state.uomMenuOpen = null;
        this.state.uomEditModal = true;
    }

    closeEditUomModal() { this.state.uomEditModal = false; }

    async saveEditUom() {
        const r = this.state.uomEditRecord;
        if (!r.name.trim()) { this.state.uomEditError = 'Unit Name is required'; return; }
        try {
            const res = await this.rpc('/tranzact/uom/update', {
                uom_id: r.id, name: r.name, eway_bill_uom: r.eway_bill_uom, description: r.description,
            });
            if (res.success) {
                this.state.uomEditModal = false;
                await this.loadUomList();
            } else {
                this.state.uomEditError = res.error || 'Failed to update';
            }
        } catch(e) { this.state.uomEditError = 'Failed to update'; }
    }

    confirmDeleteUom(id) { this.state.uomDeleteConfirm = id; this.state.uomMenuOpen = null; }

    async doDeleteUom() {
        try {
            await this.rpc('/tranzact/uom/delete', { uom_id: this.state.uomDeleteConfirm });
        } catch(e) {}
        this.state.uomDeleteConfirm = null;
        await this.loadUomList();
    }

    toggleUomMenu(id) { this.state.uomMenuOpen = this.state.uomMenuOpen === id ? null : id; }

    // ── Tax Options ──────────────────────────────────────────────
    async loadTaxOptions() {
        try {
            const res = await this.rpc('/tranzact/settings/tax_options', {});
            this.state.taxOptions = res.taxes || [];
        } catch(e) { this.state.taxOptions = []; }
    }

    async toggleTaxOption(taxId, currentVal) {
        const newVal = !currentVal;
        const tax = this.state.taxOptions.find(t => t.id === taxId);
        if (tax) tax.is_enabled = newVal;
        try {
            await this.rpc('/tranzact/settings/tax_options/toggle', { tax_id: taxId, is_enabled: newVal });
        } catch(e) { if (tax) tax.is_enabled = currentVal; }
    }

    // ── Inventory Settings — Stores ──────────────────────────
    async loadInvStores() {
        try {
            const res = await this.rpc('/tranzact/settings/inv_stores', { tab: this.state.invStoresTab });
            this.state.invStoresList = res.stores || [];
        } catch(e) { this.state.invStoresList = []; }
    }

    setInvStoresTab(tab) {
        this.state.invStoresTab = tab;
        this.state.invStoresMenuOpen = null;
        this.loadInvStores();
    }

    toggleInvStoreMenu(id) {
        this.state.invStoresMenuOpen = this.state.invStoresMenuOpen === id ? null : id;
    }

    toggleSettingsSection(key) {
        this.state.settingsExpandedSections[key] = !this.state.settingsExpandedSections[key];
    }

    // ── Inventory Settings — Locations (tree) ────────────────────
    async loadInvLocations() {
        try {
            const res = await this.rpc('/tranzact/settings/inv_locations', {});
            this._rebuildLocationsFlat(res.locations || []);
        } catch(e) { this.state.invLocationsFlat = []; }
    }

    _rebuildLocationsFlat(flatList) {
        // Build parent→children map
        const map = {};
        flatList.forEach(l => { map[l.id] = { ...l, children: [] }; });
        const roots = [];
        flatList.forEach(l => {
            if (l.parent_id && map[l.parent_id]) {
                map[l.parent_id].children.push(map[l.id]);
            } else {
                roots.push(map[l.id]);
            }
        });
        // Only show top-level locations — sub-locations shown in the Sub Locations column
        this.state.invLocationsFlat = roots.map(node => ({
            id: node.id,
            name: node.name,
            code: node.code,
            parent_id: node.parent_id,
            store_id: node.store_id || false,
            store_name: node.store_name || '',
            depth: 0,
            has_children: node.children.length > 0,
            children_count: node.children.length,
            children_names: node.children.map(c => c.name).join(', '),
            _children: node.children,
        }));
    }

    toggleLocationExpand(id) {
        this.state.invLocationsExpanded[id] = !this.state.invLocationsExpanded[id];
        // Re-use cached flat server data by re-running walk — reload from server for simplicity
        this.loadInvLocations();
    }

    toggleInvLocationMenu(id) {
        this.state.invLocationsMenuOpen = this.state.invLocationsMenuOpen === id ? null : id;
    }

    openInvLocationAdd(parentId = null, parentName = '') {
        this.state.invLocationsForm = { name: '', code: '', store_id: '' };
        this.state.invLocationsAddParentId = parentId;
        this.state.invLocationsAddParentName = parentName;
        this.state.invLocationsAddModal = true;
    }

    async saveInvLocationAdd() {
        const f = this.state.invLocationsForm;
        if (!f.name || !f.name.trim()) { alert('Location name is required'); return; }
        try {
            const payload = { name: f.name.trim(), code: (f.code || '').trim(), store_id: f.store_id ? parseInt(f.store_id) : null };
            if (this.state.invLocationsAddParentId) payload.parent_id = this.state.invLocationsAddParentId;
            const res = await this.rpc('/tranzact/inventory/location/create', payload);
            if (res.success) {
                this.state.invLocationsAddModal = false;
                // Auto-expand the parent so the new child is visible
                if (this.state.invLocationsAddParentId) {
                    this.state.invLocationsExpanded[this.state.invLocationsAddParentId] = true;
                }
                await this.loadInvLocations();
                await this.loadLocations();
            } else {
                alert(res.error || 'Error creating location');
            }
        } catch(e) { alert('Error creating location'); }
    }

    openInvLocationEdit(loc) {
        this.state.invLocationsEditId = loc.id;
        this.state.invLocationsForm = { name: loc.name, code: loc.code || '', store_id: loc.store_id || '' };
        this.state.invLocationsEditModal = true;
    }

    async saveInvLocationEdit() {
        const f = this.state.invLocationsForm;
        if (!f.name || !f.name.trim()) { alert('Location name is required'); return; }
        try {
            const res = await this.rpc('/tranzact/inventory/location/update', {
                location_id: this.state.invLocationsEditId,
                name: f.name.trim(),
                code: (f.code || '').trim(),
                store_id: f.store_id ? parseInt(f.store_id) : null,
            });
            if (res.success) {
                this.state.invLocationsEditModal = false;
                this.state.invLocationsMenuOpen = null;
                await this.loadInvLocations();
                await this.loadLocations();
            } else {
                alert(res.error || 'Error updating location');
            }
        } catch(e) { alert('Error updating location'); }
    }

    confirmDeleteInvLocation(id) {
        this.state.invLocationsDeleteId = id;
        this.state.invLocationsMenuOpen = null;
        this.state.invLocationsDeleteModal = true;
    }

    async deleteInvLocation() {
        try {
            const res = await this.rpc('/tranzact/inventory/location/delete', { location_id: this.state.invLocationsDeleteId });
            if (res.success) {
                this.state.invLocationsDeleteModal = false;
                await this.loadInvLocations();
                await this.loadLocations();
            } else {
                alert(res.error || 'Cannot delete: remove sub-locations first.');
                this.state.invLocationsDeleteModal = false;
            }
        } catch(e) { alert('Error deleting location'); }
    }

    // ── Sub-location management modal ────────────────────────────
    async openSubLocModal(loc) {
        this.state.invLocationsMenuOpen = null;
        this.state.invSubLocParentId = loc.id;
        this.state.invSubLocParentName = loc.name;
        this.state.invSubLocAddMode = false;
        this.state.invSubLocEditId = null;
        this.state.invSubLocMenuOpen = null;
        this.state.invSubLocDeleteModal = false;
        await this._loadSubLocs();
        this.state.invSubLocModal = true;
    }

    async _loadSubLocs() {
        try {
            const res = await this.rpc('/tranzact/settings/inv_locations/children', { parent_id: this.state.invSubLocParentId });
            this.state.invSubLocList = res.locations || [];
        } catch(e) { this.state.invSubLocList = []; }
    }

    toggleSubLocMenu(id) {
        this.state.invSubLocMenuOpen = this.state.invSubLocMenuOpen === id ? null : id;
    }

    openSubLocAdd() {
        this.state.invSubLocAddForm = { name: '', code: '' };
        this.state.invSubLocAddMode = true;
        this.state.invSubLocEditId = null;
    }

    async saveSubLocAdd() {
        const f = this.state.invSubLocAddForm;
        if (!f.name || !f.name.trim()) { alert('Name is required'); return; }
        try {
            const res = await this.rpc('/tranzact/inventory/location/create', {
                name: f.name.trim(),
                code: (f.code || '').trim(),
                parent_id: this.state.invSubLocParentId,
            });
            if (res.success) {
                this.state.invSubLocAddMode = false;
                await this._loadSubLocs();
                await this.loadInvLocations();
            } else { alert(res.error || 'Error'); }
        } catch(e) { alert('Error creating sub-location'); }
    }

    openSubLocEdit(sub) {
        this.state.invSubLocMenuOpen = null;
        this.state.invSubLocEditId = sub.id;
        this.state.invSubLocEditForm = { name: sub.name, code: sub.code || '' };
        this.state.invSubLocAddMode = false;
    }

    async saveSubLocEdit() {
        const f = this.state.invSubLocEditForm;
        if (!f.name || !f.name.trim()) { alert('Name is required'); return; }
        try {
            const res = await this.rpc('/tranzact/inventory/location/update', {
                location_id: this.state.invSubLocEditId,
                name: f.name.trim(),
                code: (f.code || '').trim(),
            });
            if (res.success) {
                this.state.invSubLocEditId = null;
                await this._loadSubLocs();
                await this.loadInvLocations();
            } else { alert(res.error || 'Error'); }
        } catch(e) { alert('Error updating sub-location'); }
    }

    confirmSubLocDelete(id) {
        this.state.invSubLocMenuOpen = null;
        this.state.invSubLocDeleteId = id;
        this.state.invSubLocDeleteModal = true;
    }

    async deleteSubLoc() {
        try {
            const res = await this.rpc('/tranzact/inventory/location/delete', { location_id: this.state.invSubLocDeleteId });
            if (res.success) {
                this.state.invSubLocDeleteModal = false;
                await this._loadSubLocs();
                await this.loadInvLocations();
            } else {
                alert(res.error || 'Cannot delete');
                this.state.invSubLocDeleteModal = false;
            }
        } catch(e) { alert('Error'); }
    }

    // ── Document Number Format ────────────────────────────────────────────────

    toggleDocSeriesMenu(seriesId) {
        this.state.docSeriesMenuOpen = this.state.docSeriesMenuOpen === seriesId ? null : seriesId;
    }

    getDocSeriesPreview(form) {
        const prefix = form.prefix || '';
        const num = parseInt(form.next_number) || 1;
        const pad = parseInt(form.padding) || 5;
        return prefix ? prefix + String(num).padStart(pad, '0') : '';
    }

    async loadDocSeries() {
        try {
            const data = await this.rpc('/tranzact/settings/doc_series', {});
            this.state.docSeriesTypes = Object.entries(data).map(([key, val]) => ({
                key,
                label: val.label,
                is_auto: val.series.length > 0 ? val.series[0].is_auto : true,
                series: val.series,
            }));
        } catch(e) {
            this.state.docSeriesTypes = [];
        }
    }

    openDocSeriesAdd(docType, docLabel) {
        this.state.docSeriesAddDocType = docType;
        this.state.docSeriesAddDocLabel = docLabel;
        this.state.docSeriesForm = { name: '', prefix: '', next_number: 1, padding: 5, reset_type: 'never' };
        this.state.docSeriesAddModal = true;
    }

    async saveDocSeriesAdd() {
        const f = this.state.docSeriesForm;
        if (!f.name || !f.prefix) { alert('Name and Prefix are required'); return; }
        try {
            const res = await this.rpc('/tranzact/settings/doc_series/create', {
                document_type: this.state.docSeriesAddDocType,
                name: f.name,
                prefix: f.prefix,
                next_number: parseInt(f.next_number) || 1,
                padding: parseInt(f.padding) || 5,
                reset_type: f.reset_type,
                is_auto: true,
            });
            if (res.success) {
                this.state.docSeriesAddModal = false;
                await this.loadDocSeries();
            }
        } catch(e) { alert('Error saving series'); }
    }

    openDocSeriesEdit(docType, series) {
        this.state.docSeriesEditId = series.id;
        this.state.docSeriesEditDocType = docType;
        this.state.docSeriesEditForm = {
            name: series.name,
            prefix: series.prefix,
            next_number: series.next_number_raw,
            padding: series.padding,
            reset_type: series.reset_type,
        };
        this.state.docSeriesEditModal = true;
    }

    async saveDocSeriesEdit() {
        const f = this.state.docSeriesEditForm;
        try {
            const res = await this.rpc('/tranzact/settings/doc_series/update', {
                series_id: this.state.docSeriesEditId,
                name: f.name,
                prefix: f.prefix,
                next_number: parseInt(f.next_number) || 1,
                padding: parseInt(f.padding) || 5,
                reset_type: f.reset_type,
            });
            if (res.success) {
                this.state.docSeriesEditModal = false;
                await this.loadDocSeries();
            }
        } catch(e) { alert('Error updating series'); }
    }

    deleteDocSeries(docType, seriesId) {
        this.state.docSeriesDeleteDocType = docType;
        this.state.docSeriesDeleteId = seriesId;
        this.state.docSeriesDeleteModal = true;
    }

    async confirmDeleteDocSeries() {
        try {
            const res = await this.rpc('/tranzact/settings/doc_series/delete', { series_id: this.state.docSeriesDeleteId });
            if (res.success) {
                this.state.docSeriesDeleteModal = false;
                await this.loadDocSeries();
            }
        } catch(e) { this.state.docSeriesDeleteModal = false; }
    }

    async toggleDocSeriesAuto(docType) {
        const idx = this.state.docSeriesTypes.findIndex(d => d.key === docType);
        if (idx === -1) return;
        const newVal = !this.state.docSeriesTypes[idx].is_auto;
        // Update UI immediately for instant feedback
        this.state.docSeriesTypes[idx].is_auto = newVal;
        // Persist to backend for each existing series
        for (let i = 0; i < this.state.docSeriesTypes[idx].series.length; i++) {
            const s = this.state.docSeriesTypes[idx].series[i];
            this.state.docSeriesTypes[idx].series[i] = { ...s, is_auto: newVal };
            await this.rpc('/tranzact/settings/doc_series/update', { series_id: s.id, is_auto: newVal }).catch(() => {});
        }
    }

    async loadSettingsUsers() {
        try {
            const result = await this.rpc('/tranzact/settings/users', {
                page: this.state.settingsUsersPage,
                per_page: this.state.settingsUsersPerPage,
                sort_field: this.state.settingsUsersSort.field,
                sort_dir: this.state.settingsUsersSort.asc ? 'asc' : 'desc',
                search_name: this.state.settingsUsersFilter.name,
                search_email: this.state.settingsUsersFilter.email,
                search_phone: this.state.settingsUsersFilter.phone,
                search_team: this.state.settingsUsersFilter.team,
            });
            this.state.settingsUsers = result.users || [];
            this.state.settingsUsersTotal = result.total || 0;
        } catch (e) {
            this.state.settingsUsers = [];
            this.state.settingsUsersTotal = 0;
        }
    }

    settingsSortUsers(field) {
        if (this.state.settingsUsersSort.field === field) {
            this.state.settingsUsersSort.asc = !this.state.settingsUsersSort.asc;
        } else {
            this.state.settingsUsersSort.field = field;
            this.state.settingsUsersSort.asc = true;
        }
        this.state.settingsUsersPage = 1;
        this.loadSettingsUsers();
    }

    onSettingsUserFilter(field, ev) {
        this.state.settingsUsersFilter[field] = ev.target.value;
        this.state.settingsUsersPage = 1;
        this.loadSettingsUsers();
    }

    settingsUsersGoPage(page) {
        const totalPages = Math.ceil(this.state.settingsUsersTotal / this.state.settingsUsersPerPage) || 1;
        if (page < 1 || page > totalPages) return;
        this.state.settingsUsersPage = page;
        this.loadSettingsUsers();
    }

    settingsUsersPageStart() {
        return (this.state.settingsUsersPage - 1) * this.state.settingsUsersPerPage + 1;
    }

    settingsUsersPageEnd() {
        return Math.min(this.state.settingsUsersPage * this.state.settingsUsersPerPage, this.state.settingsUsersTotal);
    }

    settingsUsersTotalPages() {
        return Math.ceil(this.state.settingsUsersTotal / this.state.settingsUsersPerPage) || 1;
    }

    onSettingsUsersPerPageChange(ev) {
        this.state.settingsUsersPerPage = parseInt(ev.target.value) || 7;
        this.state.settingsUsersPage = 1;
        this.loadSettingsUsers();
    }

    openAddUserModal() {
        this.state.settingsNewUser = { name: '', email: '', phone: '', team: '' };
        this.state.settingsAddUserModal = true;
    }

    closeAddUserModal() {
        this.state.settingsAddUserModal = false;
    }

    // ── Teams ─────────────────────────────────────────────────────

    async loadSettingsTeams() {
        try {
            const result = await this.rpc('/tranzact/settings/teams', {
                page: this.state.settingsTeamsPage,
                per_page: this.state.settingsTeamsPerPage,
                sort_field: this.state.settingsTeamsSort.field,
                sort_dir: this.state.settingsTeamsSort.asc ? 'asc' : 'desc',
                search_name: this.state.settingsTeamsFilter.name,
                search_description: this.state.settingsTeamsFilter.description,
            });
            this.state.settingsTeams = result.teams || [];
            this.state.settingsTeamsTotal = result.total || 0;
        } catch (e) {
            this.state.settingsTeams = [];
            this.state.settingsTeamsTotal = 0;
        }
    }

    settingsSortTeams(field) {
        if (this.state.settingsTeamsSort.field === field) {
            this.state.settingsTeamsSort.asc = !this.state.settingsTeamsSort.asc;
        } else {
            this.state.settingsTeamsSort.field = field;
            this.state.settingsTeamsSort.asc = true;
        }
        this.state.settingsTeamsPage = 1;
        this.loadSettingsTeams();
    }

    onSettingsTeamFilter(field, ev) {
        this.state.settingsTeamsFilter[field] = ev.target.value;
        this.state.settingsTeamsPage = 1;
        this.loadSettingsTeams();
    }

    settingsTeamsGoPage(page) {
        const totalPages = Math.ceil(this.state.settingsTeamsTotal / this.state.settingsTeamsPerPage) || 1;
        if (page < 1 || page > totalPages) return;
        this.state.settingsTeamsPage = page;
        this.loadSettingsTeams();
    }

    settingsTeamsPageStart() {
        return (this.state.settingsTeamsPage - 1) * this.state.settingsTeamsPerPage + 1;
    }

    settingsTeamsPageEnd() {
        return Math.min(this.state.settingsTeamsPage * this.state.settingsTeamsPerPage, this.state.settingsTeamsTotal);
    }

    settingsTeamsTotalPages() {
        return Math.ceil(this.state.settingsTeamsTotal / this.state.settingsTeamsPerPage) || 1;
    }

    onSettingsTeamsPerPageChange(ev) {
        this.state.settingsTeamsPerPage = parseInt(ev.target.value) || 7;
        this.state.settingsTeamsPage = 1;
        this.loadSettingsTeams();
    }

    openAddTeamModal() {
        this.state.settingsNewTeam = { name: '', description: '' };
        this.state.settingsAddTeamModal = true;
    }

    closeAddTeamModal() {
        this.state.settingsAddTeamModal = false;
    }

    async saveNewTeam() {
        const { name, description } = this.state.settingsNewTeam;
        if (!name.trim()) {
            this.notification.add('Team name is required', { type: 'warning' });
            return;
        }
        try {
            await this.rpc('/tranzact/settings/team/create', { name: name.trim(), description });
            this.state.settingsAddTeamModal = false;
            await this.loadSettingsTeams();
            this.notification.add('Team created', { type: 'success' });
        } catch (e) {
            this.notification.add('Failed to create team', { type: 'danger' });
        }
    }

    async deleteTeam(teamId, teamName) {
        if (!confirm(`Delete team "${teamName}"? This cannot be undone.`)) return;
        try {
            await this.rpc('/tranzact/settings/team/delete', { team_id: teamId });
            await this.loadSettingsTeams();
            this.notification.add('Team deleted', { type: 'success' });
        } catch (e) {
            this.notification.add('Failed to delete team', { type: 'danger' });
        }
    }

    // ── Addresses ─────────────────────────────────────────────────

    async loadSettingsAddresses(section) {
        const addrType = section === 'billing_address' ? 'billing' : 'delivery';
        try {
            const result = await this.rpc('/tranzact/settings/addresses', { address_type: addrType });
            this.state.settingsAddresses = result.addresses || [];
            if (result.company_name) this.state.settingsCompanyName = result.company_name;
        } catch (e) {
            this.state.settingsAddresses = [];
        }
    }

    openSettingsAddressModal(existing = null) {
        this.state.settingsAddressEditId = existing ? existing.id : null;
        this.state.settingsNewAddress = existing ? {
            name: existing.name || '',
            address_line_1: existing.address_line_1 || '',
            address_line_2: existing.address_line_2 || '',
            pincode: existing.pincode || '',
            city: existing.city || '',
            state_name: existing.state_name || '',
            country_name: existing.country_name || 'India',
            gst_number: existing.gst_number || '',
            gst_type: existing.gst_type || 'Regular',
        } : { name: '', address_line_1: '', address_line_2: '', pincode: '', city: '', state_name: '', country_name: 'India', gst_number: '', gst_type: 'Regular' };
        this.state.settingsGstError = '';
        this.state.settingsAddressModal = true;
    }

    closeSettingsAddressModal() {
        this.state.settingsAddressModal = false;
        this.state.settingsGstError = '';
    }

    async settingsFetchGst() {
        const gstin = (this.state.settingsNewAddress.gst_number || '').trim().toUpperCase();
        if (gstin.length !== 15) {
            this.state.settingsGstError = 'Please enter a valid 15-character GSTIN.';
            return;
        }
        this.state.settingsGstFetching = true;
        this.state.settingsGstError = '';
        try {
            const result = await this.rpc('/tranzact/network/gst/lookup', { gstin });
            if (result && result.success) {
                const addr = this.state.settingsNewAddress;
                this.state.settingsNewAddress = {
                    ...addr,
                    name: result.company_name || addr.name,
                    address_line_1: result.address_line_1 || addr.address_line_1,
                    address_line_2: result.address_line_2 || addr.address_line_2,
                    pincode: result.pincode || addr.pincode,
                    city: result.city || addr.city,
                    state_name: result.state_name || addr.state_name,
                    country_name: 'India',
                    gst_type: result.gst_type || addr.gst_type,
                };
            } else {
                this.state.settingsGstError = result.error || 'Could not fetch details. Please fill manually.';
            }
        } catch (e) {
            this.state.settingsGstError = 'Failed to fetch GST details.';
        }
        this.state.settingsGstFetching = false;
    }

    async saveNewAddress() {
        const a = this.state.settingsNewAddress;
        if (!a.name.trim()) {
            this.notification.add('Location Name is required', { type: 'warning' });
            return;
        }
        const addrType = this.state.settingsSection === 'billing_address' ? 'billing' : 'delivery';
        try {
            const payload = {
                name: a.name.trim(),
                address_line_1: a.address_line_1 || '',
                address_line_2: a.address_line_2 || '',
                pincode: a.pincode || '',
                city: a.city || '',
                state_name: a.state_name || '',
                country_name: a.country_name || 'India',
                gst_number: a.gst_number || '',
                gst_type: a.gst_type || 'Regular',
            };
            if (this.state.settingsAddressEditId) {
                await this.rpc('/tranzact/settings/address/update', { address_id: this.state.settingsAddressEditId, ...payload });
            } else {
                await this.rpc('/tranzact/settings/address/create', { address_type: addrType, ...payload });
            }
            this.state.settingsAddressModal = false;
            await this.loadSettingsAddresses(this.state.settingsSection);
            this.notification.add('Address saved', { type: 'success' });
        } catch (e) {
            this.notification.add('Failed to save address', { type: 'danger' });
        }
    }

    async settingsDeleteAddress(addrId, addrName) {
        if (!confirm(`Delete "${addrName}"? This cannot be undone.`)) return;
        try {
            await this.rpc('/tranzact/settings/address/delete', { address_id: addrId });
            await this.loadSettingsAddresses(this.state.settingsSection);
            this.notification.add('Address deleted', { type: 'success' });
        } catch (e) {
            this.notification.add('Failed to delete address', { type: 'danger' });
        }
    }

    getAddressFullLine(addr) {
        const parts = [addr.address_line_1, addr.address_line_2, addr.city, addr.state_name, addr.country_name].filter(Boolean);
        return parts.join(', ');
    }

    // ── Permissions ──────────────────────────────────────────────

    async loadSettingsPermissions(userId = null) {
        try {
            const payload = userId ? { user_id: userId } : {};
            const result = await this.rpc('/tranzact/settings/permissions', payload);
            this.state.settingsPermissions = result.permissions || [];
            this.state.settingsPermChecked = result.checked_map || {};
            this.state.settingsPermUserId = result.user_id || null;
            this.state.settingsPermUserName = result.user_name || '';
            this.state.settingsPermSaveMsg = '';

            // Auto-expand items marked expanded_default (recursively)
            const autoExpand = (items) => {
                for (const item of items) {
                    if (item.expanded_default) {
                        this.state.settingsPermissionsExpanded[item.key] = true;
                    }
                    if (item.children && item.children.length) autoExpand(item.children);
                }
            };
            autoExpand(this.state.settingsPermissions);
        } catch (e) {
            this.state.settingsPermissions = [];
        }
    }

    async savePermissions() {
        if (this.state.settingsPermSaving) return;
        this.state.settingsPermSaving = true;
        this.state.settingsPermSaveMsg = '';
        try {
            const result = await this.rpc('/tranzact/settings/permissions/save', {
                user_id: this.state.settingsPermUserId,
                checked_map: { ...this.state.settingsPermChecked },
            });
            if (result.success) {
                this.state.settingsPermSaveMsg = 'success';
            } else {
                this.state.settingsPermSaveMsg = 'error';
            }
        } catch (e) {
            this.state.settingsPermSaveMsg = 'error';
        } finally {
            this.state.settingsPermSaving = false;
            // Auto-clear the message after 3 seconds
            setTimeout(() => { this.state.settingsPermSaveMsg = ''; }, 3000);
        }
    }

    togglePermissionRow(key) {
        this.state.settingsPermissionsExpanded[key] = !this.state.settingsPermissionsExpanded[key];
    }

    togglePermCheck(itemKey, level) {
        const stateKey = itemKey + '_' + level;
        this.state.settingsPermChecked[stateKey] = !this.state.settingsPermChecked[stateKey];
    }

    isPermChecked(itemKey, level) {
        return !!this.state.settingsPermChecked[itemKey + '_' + level];
    }

    openUserPermissions(userId, userName) {
        // Navigate to My Permissions section but loaded for a specific user
        this.state.settingsSection = 'my_permissions';
        this.loadSettingsPermissions(userId);
    }

    _permMatches(item, q) {
        if (!q) return true;
        if (item.name.toLowerCase().includes(q)) return true;
        return (item.children || []).some(c => this._permMatches(c, q));
    }

    // Returns a flat list of visible permission items with depth for indentation
    getFlatPermissions() {
        const q = this.state.settingsPermissionsSearch.toLowerCase();
        const flat = [];
        const walk = (items, depth) => {
            for (const item of items) {
                if (!this._permMatches(item, q)) continue;
                flat.push({
                    key: item.key,
                    name: item.name,
                    levels: item.levels,
                    depth,
                    hasChildren: !!(item.children && item.children.length),
                    isExpanded: !!this.state.settingsPermissionsExpanded[item.key],
                    _children: item.children || [],
                });
                if (item.children && item.children.length && this.state.settingsPermissionsExpanded[item.key]) {
                    walk(item.children, depth + 1);
                }
            }
        };
        walk(this.state.settingsPermissions, 0);
        return flat;
    }

    // ── Network — Buyers & Suppliers ──────────────────────────────

    openBuyersSuppliersView() {
        this.state.spShowDocForm = false;
        this.state.currentView = 'network';
        this.closeSidebar();
        this._saveNavState();
        this.loadNetworkCompanies();
        this.loadNetworkTags();
    }

    async loadNetworkCompanies() {
        this.state.networkLoading = true;
        try {
            const res = await this.rpc('/tranzact/network/companies', {
                category: this.state.networkCategoryFilter,
                tag_id: this.state.networkTagFilter || null,
                status: this.state.networkStatusFilter,
                search_name: this.state.networkSearchName,
                search_contact: this.state.networkSearchContact,
                sort_field: this.state.networkSortField,
                sort_dir: this.state.networkSortDir,
                page: this.state.networkPage,
                per_page: this.state.networkPerPage,
            });
            this.state.networkCompanies = res.companies || [];
            this.state.networkTotal = res.total || 0;
        } catch (_) {
            this.state.networkCompanies = [];
        }
        this.state.networkLoading = false;
    }

    async loadNetworkTags() {
        try {
            const res = await this.rpc('/tranzact/network/tags', {});
            this.state.networkTags = res.tags || [];
        } catch (_) {}
    }

    networkSortBy(field) {
        if (this.state.networkSortField === field) {
            this.state.networkSortDir = this.state.networkSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.networkSortField = field;
            this.state.networkSortDir = 'asc';
        }
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    getNetworkSortClass(field) {
        if (this.state.networkSortField !== field) return 'tz-sort-arrows';
        return this.state.networkSortDir === 'asc' ? 'tz-sort-arrows active-asc' : 'tz-sort-arrows active-desc';
    }

    networkGoPage(p) {
        const max = this.networkTotalPages();
        if (p < 1 || p > max) return;
        this.state.networkPage = p;
        this.loadNetworkCompanies();
    }

    networkTotalPages() {
        return Math.max(1, Math.ceil(this.state.networkTotal / this.state.networkPerPage));
    }

    networkPageStart() {
        if (!this.state.networkTotal) return 0;
        return (this.state.networkPage - 1) * this.state.networkPerPage + 1;
    }

    networkPageEnd() {
        return Math.min(this.state.networkPage * this.state.networkPerPage, this.state.networkTotal);
    }

    onNetworkCategoryFilter(e) {
        this.state.networkCategoryFilter = e.target.value;
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    onNetworkTagFilter(e) {
        this.state.networkTagFilter = e.target.value;
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    onNetworkStatusFilter(e) {
        this.state.networkStatusFilter = e.target.value;
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    onNetworkSearchName(e) {
        this.state.networkSearchName = e.target.value;
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    onNetworkSearchContact(e) {
        this.state.networkSearchContact = e.target.value;
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    onNetworkPerPageChange(e) {
        this.state.networkPerPage = parseInt(e.target.value) || 10;
        this.state.networkPage = 1;
        this.loadNetworkCompanies();
    }

    networkToggleSelect(id) {
        const idx = this.state.networkSelectedIds.indexOf(id);
        if (idx === -1) this.state.networkSelectedIds.push(id);
        else this.state.networkSelectedIds.splice(idx, 1);
        this.state.networkSelectAll = this.state.networkSelectedIds.length === this.state.networkCompanies.length;
    }

    networkToggleSelectAll() {
        this.state.networkSelectAll = !this.state.networkSelectAll;
        this.state.networkSelectedIds = this.state.networkSelectAll
            ? this.state.networkCompanies.map(c => c.id)
            : [];
    }

    networkIsSelected(id) {
        return this.state.networkSelectedIds.includes(id);
    }

    openNetworkAddModal() {
        this.state.networkAddForm = {
            contact_person_name: '', contact_person_email: '', contact_person_phone: '',
            name: '', email: '', gst_number: '', gst_type: 'Regular',
            address_line_1: '', address_line_2: '', pincode: '', city: '',
            state_name: '', country_name: 'India', company_reference_code: '',
            category: 'Both', tag_ids: [],
        };
        this.state.networkAddError = '';
        this.state.networkShowAddModal = true;
    }

    closeNetworkAddModal() {
        this.state.networkShowAddModal = false;
    }

    isGstValid() {
        const gst = (this.state.networkAddForm.gst_number || '').trim().toUpperCase();
        return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst);
    }

    onGstNumberInput(e) {
        this.state.networkAddForm.gst_number = e.target.value.toUpperCase();
    }

    async fetchGstDetails() {
        if (!this.isGstValid()) return;
        try {
            const result = await this.rpc('/tranzact/network/gst/lookup', {
                gstin: this.state.networkAddForm.gst_number,
            });
            if (result && result.success) {
                const f = this.state.networkAddForm;
                if (result.company_name) f.name = result.company_name;
                if (result.address_line_1) f.address_line_1 = result.address_line_1;
                if (result.address_line_2) f.address_line_2 = result.address_line_2;
                if (result.city) f.city = result.city;
                if (result.pincode) f.pincode = result.pincode;
                if (result.state_name) f.state_name = result.state_name;
                if (result.gst_type) f.gst_type = result.gst_type;
                if (!result.partial) {
                    const status = result.gst_status ? ` (${result.gst_status})` : '';
                    this.showToast(`GST details fetched successfully!${status}`, 'success');
                }
            } else {
                this.showToast(result.error || 'Could not fetch GST details.', 'error');
            }
        } catch (e) {
            this.showToast('Failed to fetch GST details.', 'error');
        }
    }

    // ── Company Detail Page ──────────────────────────────────────────
    async openNetworkDetail(companyId) {
        this.state.networkDetailLoading = true;
        this.state.networkDetailCompany = null;
        this.state.currentView = 'networkDetail';
        this.state.networkDetailSection = 'primary';
        this.state.networkDetailEditMode = false;
        if (this._sectionObserver) { this._sectionObserver.disconnect(); this._sectionObserver = null; }
        try {
            const result = await this.rpc('/tranzact/network/company/detail', { company_id: companyId });
            if (result && result.success) {
                this.state.networkDetailCompany = result.company;
                // Set up scroll observer after DOM renders
                setTimeout(() => this.setupSectionObserver(), 200);
            }
        } catch (e) {
            this.showToast('Failed to load company details.', 'error');
        } finally {
            this.state.networkDetailLoading = false;
        }
    }

    setupSectionObserver() {
        if (this._sectionObserver) this._sectionObserver.disconnect();
        const content = document.querySelector('.tz-detail-content');
        if (!content) return;
        const sections = content.querySelectorAll('[data-section]');
        if (!sections.length) return;
        this._sectionObserver = new IntersectionObserver((entries) => {
            // Pick the section with the largest visible area
            let best = null, bestRatio = -1;
            entries.forEach(e => {
                if (e.intersectionRatio > bestRatio) {
                    bestRatio = e.intersectionRatio;
                    best = e.target.dataset.section;
                }
            });
            if (best && bestRatio > 0) this.state.networkDetailSection = best;
        }, { root: content, threshold: [0, 0.1, 0.25, 0.5, 0.75, 1.0], rootMargin: '-5% 0px -60% 0px' });
        sections.forEach(s => this._sectionObserver.observe(s));
    }

    scrollToSection(sectionKey) {
        this.state.networkDetailSection = sectionKey;
        const el = document.getElementById('tz-section-' + sectionKey);
        const container = document.querySelector('.tz-detail-content');
        if (el && container) {
            // Scroll within the content container only — not the whole page
            const offset = el.offsetTop - container.offsetTop;
            container.scrollTo({ top: offset - 16, behavior: 'smooth' });
        }
    }

    closeNetworkDetail() {
        if (this._sectionObserver) { this._sectionObserver.disconnect(); this._sectionObserver = null; }
        this.state.currentView = 'network';
        this.state.networkDetailCompany = null;
    }

    startEditCompany() {
        const c = this.state.networkDetailCompany;
        this.state.networkDetailForm = {
            name: c.name, category: c.category, email: c.email,
            contact_number: c.contact_number, gst_number: c.gst_number,
            gst_type: c.gst_type, reference: c.reference, tcs: c.tcs,
        };
        this.state.networkDetailEditMode = true;
    }

    cancelEditCompany() {
        this.state.networkDetailEditMode = false;
        this.state.networkDetailForm = null;
    }

    async saveEditCompany() {
        const f = this.state.networkDetailForm;
        if (!f.name || !f.name.trim()) return;
        try {
            await this.rpc('/tranzact/network/company/update', {
                company_id: this.state.networkDetailCompany.id,
                ...f,
            });
            Object.assign(this.state.networkDetailCompany, f);
            this.state.networkDetailEditMode = false;
            this.showToast('Company updated.', 'success');
            this.loadNetworkCompanies();
        } catch (e) {
            this.showToast('Failed to update company.', 'error');
        }
    }

    // Address modal
    openAddressModal(type, existing = null) {
        this.state.networkOpenMenuKey = null;
        this.state.networkAddressModalType = type;
        this.state.networkAddressEditId = existing ? existing.id : null;
        this.state.networkAddressForm = existing ? {
            label: existing.label, gst_number: existing.gst_number || '',
            line1: existing.line1, line2: existing.line2,
            city: existing.city, state_name: existing.state_name, pincode: existing.pincode,
            country_name: existing.country_name || 'India', gst_type: existing.gst_type || 'Regular',
        } : { label: '', gst_number: '', line1: '', line2: '', city: '', state_name: '', pincode: '', country_name: 'India', gst_type: 'Regular' };
        this.state.networkShowAddressModal = true;
    }

    closeAddressModal() {
        this.state.networkShowAddressModal = false;
    }

    async fetchAddressGst() {
        const gstin = (this.state.networkAddressForm.gst_number || '').trim().toUpperCase();
        if (gstin.length !== 15) { this.showToast('Enter a valid 15-character GSTIN.', 'error'); return; }
        try {
            const result = await this.rpc('/tranzact/network/gst/lookup', { gstin });
            if (result && result.success) {
                const f = this.state.networkAddressForm;
                if (result.state_name) f.state_name = result.state_name;
                if (result.city) f.city = result.city;
                if (result.pincode) f.pincode = result.pincode;
                if (result.address_line_1) f.line1 = result.address_line_1;
                if (result.address_line_2) f.line2 = result.address_line_2;
                if (result.gst_type) f.gst_type = result.gst_type;
                if (result.company_name && !f.label) f.label = result.company_name;
                this.showToast(result.partial ? 'State filled from GSTIN.' : 'GST details fetched!', 'success');
            } else {
                this.showToast(result.error || 'Could not fetch GST details.', 'error');
            }
        } catch (e) {
            this.showToast('GST lookup failed.', 'error');
        }
    }

    async saveAddressModal() {
        const f = this.state.networkAddressForm;
        const c = this.state.networkDetailCompany;
        try {
            if (this.state.networkAddressEditId) {
                await this.rpc('/tranzact/network/address/update', {
                    address_id: this.state.networkAddressEditId, ...f,
                });
                const list = this.state.networkAddressModalType === 'billing'
                    ? c.billing_addresses : c.delivery_locations;
                const idx = list.findIndex(a => a.id === this.state.networkAddressEditId);
                if (idx !== -1) Object.assign(list[idx], f);
            } else {
                const res = await this.rpc('/tranzact/network/address/create', {
                    company_id: c.id, address_type: this.state.networkAddressModalType, ...f,
                });
                const newAddr = { id: res.id, ...f };
                if (this.state.networkAddressModalType === 'billing') c.billing_addresses.push(newAddr);
                else c.delivery_locations.push(newAddr);
            }
            this.state.networkShowAddressModal = false;
            this.showToast('Address saved.', 'success');
        } catch (e) {
            this.showToast('Failed to save address.', 'error');
        }
    }

    async deleteAddress(addressId, type) {
        this.state.networkOpenMenuKey = null;
        if (!confirm('Delete this address?')) return;
        try {
            await this.rpc('/tranzact/network/address/delete', { address_id: addressId });
            const c = this.state.networkDetailCompany;
            if (type === 'billing') {
                c.billing_addresses = c.billing_addresses.filter(a => a.id !== addressId);
            } else {
                c.delivery_locations = c.delivery_locations.filter(a => a.id !== addressId);
            }
        } catch (e) {
            this.showToast('Failed to delete address.', 'error');
        }
    }

    toggleMenu(key) {
        this.state.networkOpenMenuKey = this.state.networkOpenMenuKey === key ? null : key;
    }

    closeMenu() {
        this.state.networkOpenMenuKey = null;
    }

    // Primary contact (company fields) — Edit & Delete
    openPrimaryContactModal() {
        const c = this.state.networkDetailCompany;
        this.state.networkContactEditId = 'primary';
        this.state.networkContactForm = {
            name: c.contact_person_name || c.name,
            last_name: '',
            email: c.contact_person_email || c.email || '',
            phone: c.contact_person_phone || c.contact_number || '',
        };
        this.state.networkOpenMenuKey = null;
        this.state.networkShowContactModal = true;
    }

    async clearPrimaryContact() {
        this.state.networkOpenMenuKey = null;
        if (!confirm('Remove contact details?')) return;
        try {
            const c = this.state.networkDetailCompany;
            await this.rpc('/tranzact/network/company/update', {
                company_id: c.id,
                contact_person_name: '', contact_person_email: '', contact_person_phone: '',
            });
            c.contact_person_name = '';
            c.contact_person_email = '';
            c.contact_person_phone = '';
            this.showToast('Contact details cleared.', 'success');
        } catch (e) {
            this.showToast('Failed to remove contact.', 'error');
        }
    }

    // Contact modal
    openContactModal(existing = null) {
        this.state.networkContactEditId = existing ? existing.id : null;
        this.state.networkContactForm = existing
            ? { name: existing.name, last_name: existing.last_name || '', email: existing.email || '', phone: existing.phone || '' }
            : { name: '', last_name: '', email: '', phone: '' };
        this.state.networkOpenMenuKey = null;
        this.state.networkShowContactModal = true;
    }

    closeContactModal() {
        this.state.networkShowContactModal = false;
        this.state.networkContactEditId = null;
    }

    async saveContactModal() {
        const f = this.state.networkContactForm;
        if (!f.name || !f.name.trim()) return;
        try {
            if (this.state.networkContactEditId === 'primary') {
                const c = this.state.networkDetailCompany;
                await this.rpc('/tranzact/network/company/update', {
                    company_id: c.id,
                    contact_person_name: f.name,
                    contact_person_email: f.email,
                    contact_person_phone: f.phone,
                    email: f.email,
                    contact_number: f.phone,
                });
                c.contact_person_name = f.name;
                c.contact_person_email = f.email;
                c.contact_person_phone = f.phone;
                c.email = f.email;
                c.contact_number = f.phone;
                this.state.networkShowContactModal = false;
                this.state.networkContactEditId = null;
                this.showToast('Contact updated.', 'success');
                return;
            }
            if (this.state.networkContactEditId) {
                await this.rpc('/tranzact/network/contact/update', {
                    contact_id: this.state.networkContactEditId, ...f,
                });
                const contacts = this.state.networkDetailCompany.additional_contacts;
                const idx = contacts.findIndex(c => c.id === this.state.networkContactEditId);
                if (idx !== -1) Object.assign(contacts[idx], f);
                this.state.networkShowContactModal = false;
                this.state.networkContactEditId = null;
                this.showToast('Contact updated.', 'success');
                return;
            }
            const res = await this.rpc('/tranzact/network/contact/create', {
                company_id: this.state.networkDetailCompany.id,
                name: f.name, last_name: f.last_name || '',
                email: f.email, phone: f.phone,
            });
            this.state.networkDetailCompany.additional_contacts.push({ id: res.id, ...f });
            this.state.networkShowContactModal = false;
            this.showToast('Contact added.', 'success');
        } catch (e) {
            this.showToast('Failed to add contact.', 'error');
        }
    }

    async deleteContact(contactId) {
        this.state.networkOpenMenuKey = null;
        if (!confirm('Remove this contact?')) return;
        try {
            await this.rpc('/tranzact/network/contact/delete', { contact_id: contactId });
            const c = this.state.networkDetailCompany;
            c.additional_contacts = c.additional_contacts.filter(x => x.id !== contactId);
        } catch (e) {
            this.showToast('Failed to remove contact.', 'error');
        }
    }

    async saveOpeningBalance() {
        const c = this.state.networkDetailCompany;
        try {
            await this.rpc('/tranzact/network/company/update', {
                company_id: c.id,
                opening_balance_payable: parseFloat(c.opening_balance_payable) || 0,
                opening_balance_receivable: parseFloat(c.opening_balance_receivable) || 0,
            });
            this.showToast('Opening balance saved.', 'success');
        } catch (e) {
            this.showToast('Failed to save opening balance.', 'error');
        }
    }
    // ── End Detail ────────────────────────────────────────────────────

    onNetworkAddTagSelect(e) {
        const id = parseInt(e.target.value);
        if (id && !this.state.networkAddForm.tag_ids.includes(id)) {
            this.state.networkAddForm.tag_ids.push(id);
        }
        e.target.value = '';
    }

    async saveNetworkCompany() {
        const f = this.state.networkAddForm;
        if (!f.contact_person_name || !f.contact_person_name.trim()) {
            this.state.networkAddError = 'Contact Person Name is required.';
            return;
        }
        if (!f.contact_person_phone || !f.contact_person_phone.trim()) {
            this.state.networkAddError = 'Phone No. is required.';
            return;
        }
        if (!f.name || !f.name.trim()) {
            this.state.networkAddError = 'Company Name is required.';
            return;
        }
        if (!f.address_line_1 || !f.address_line_1.trim()) {
            this.state.networkAddError = 'Address Line 1 is required.';
            return;
        }
        if (!f.address_line_2 || !f.address_line_2.trim()) {
            this.state.networkAddError = 'Address Line 2 is required.';
            return;
        }
        if (!f.pincode || !f.pincode.trim()) {
            this.state.networkAddError = 'Pincode is required.';
            return;
        }
        if (!f.city || !f.city.trim()) {
            this.state.networkAddError = 'City is required.';
            return;
        }
        if (!f.state_name || !f.state_name.trim()) {
            this.state.networkAddError = 'State is required.';
            return;
        }
        try {
            const res = await this.rpc('/tranzact/network/company/create', {
                name: f.name.trim(),
                category: f.category,
                city: f.city || '',
                contact_number: f.contact_person_phone || '',
                email: f.email || '',
                gst_number: f.gst_number || '',
                gst_type: f.gst_type || 'Regular',
                address_line_1: f.address_line_1 || '',
                address_line_2: f.address_line_2 || '',
                pincode: f.pincode || '',
                state_name: f.state_name || '',
                country_name: 'India',
                company_reference_code: f.company_reference_code || '',
                contact_person_name: f.contact_person_name || '',
                contact_person_email: f.contact_person_email || '',
                contact_person_phone: f.contact_person_phone || '',
                tag_ids: f.tag_ids || [],
            });
            this.state.networkShowAddModal = false;
            this.state.networkPage = 1;
            await this.loadNetworkCompanies();
            this.notification.add('Company added successfully', { type: 'success' });
            // If opened from supplier selection flow, proceed directly to create document form
            if (this.state.spAddCompanyFromSupplierFlow) {
                this.state.spAddCompanyFromSupplierFlow = false;
                const newCompany = { id: res.id, name: f.name.trim() };
                this.openDocumentForm(this.state.spCreateDocType, newCompany);
            }
        } catch (_) {
            this.state.networkAddError = 'Failed to save company.';
        }
    }

    async deleteNetworkCompany(id) {
        if (!confirm('Delete this company? This cannot be undone.')) return;
        try {
            await this.rpc('/tranzact/network/company/delete', { company_id: id });
            await this.loadNetworkCompanies();
            this.notification.add('Company deleted', { type: 'success' });
        } catch (_) {
            this.notification.add('Failed to delete company', { type: 'danger' });
        }
    }

    async networkBulkDelete() {
        if (!this.state.networkSelectedIds.length) return;
        if (!confirm(`Delete ${this.state.networkSelectedIds.length} selected companies? This cannot be undone.`)) return;
        try {
            for (const id of this.state.networkSelectedIds) {
                await this.rpc('/tranzact/network/company/delete', { company_id: id });
            }
            this.state.networkSelectedIds = [];
            this.state.networkSelectAll = false;
            await this.loadNetworkCompanies();
            this.notification.add('Companies deleted', { type: 'success' });
        } catch (_) {
            this.notification.add('Failed to delete companies', { type: 'danger' });
        }
    }

    // ══════════════════════════════════════════════════════════════════
    // Sales & Purchase
    // ══════════════════════════════════════════════════════════════════

    async loadSpDocuments() {
        this.state.spLoading = true;
        try {
            const res = await this.rpc('/tranzact/sp/documents', {
                transaction_type: this.state.spFilterType,
                invoice_status: this.state.spFilterInvoice,
                goods_status: this.state.spFilterGoods,
                transaction_status: this.state.spFilterTransactionStatus,
                search: this.state.spSearch,
                col_search: this.state.spColSearch,
                sort_field: this.state.spSortField,
                sort_dir: this.state.spSortDir,
                page: this.state.spPage,
                per_page: this.state.spPerPage,
            });
            this.state.spDocuments = res.documents || [];
            this.state.spTotal = res.total || 0;
        } catch (e) {
            this.showToast('Failed to load documents.', 'error');
        } finally {
            this.state.spLoading = false;
        }
    }

    openSalesPurchase(filterType = null) {
        this.state.spShowDocForm = false;
        this.state.currentView = 'salesPurchase';
        this.state.spPage = 1;
        this.state.spSearch = '';
        this.state.spFilterInvoice = 'all';
        this.state.spFilterGoods = 'all';
        if (filterType === 'sales') {
            this.state.spFilterType = 'sales_transaction';
        } else if (filterType === 'purchase') {
            this.state.spFilterType = 'purchase_transaction';
        } else {
            this.state.spFilterType = 'all';
        }
        this._saveNavState();
        this.loadSpDocuments();
    }

    spSortBy(field) {
        if (this.state.spSortField === field) {
            this.state.spSortDir = this.state.spSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            this.state.spSortField = field;
            this.state.spSortDir = 'desc';
        }
        this.state.spPage = 1;
        this.loadSpDocuments();
    }

    spChangePage(delta) {
        const maxPage = Math.ceil(this.state.spTotal / this.state.spPerPage);
        const next = this.state.spPage + delta;
        if (next < 1 || next > maxPage) return;
        this.state.spPage = next;
        this.loadSpDocuments();
    }

    spChangePerPage(e) {
        this.state.spPerPage = parseInt(e.target.value);
        this.state.spPage = 1;
        this.loadSpDocuments();
    }

    spApplyFilter() {
        this.state.spPage = 1;
        this.loadSpDocuments();
    }

    spToggleSearchRow() {
        this.state.spShowSearchRow = !this.state.spShowSearchRow;
        if (!this.state.spShowSearchRow) {
            this.state.spColSearch = { companyName: '', documentNumber: '', transactionDetails: '', invoiceStatus: '', goodsStatus: '' };
            this.loadSpDocuments();
        }
    }

    spColSearchChange(col, val) {
        this.state.spColSearch = { ...this.state.spColSearch, [col]: val };
        this.state.spPage = 1;
        this.loadSpDocuments();
    }

    spToggleShowHide() {
        this.state.spShowHideOpen = !this.state.spShowHideOpen;
        if (this.state.spShowHideOpen) this.state.spTagsOpen = false;
    }

    spToggleTags() {
        this.state.spTagsOpen = !this.state.spTagsOpen;
        if (this.state.spTagsOpen) this.state.spShowHideOpen = false;
    }

    spToggleColumn(col) {
        this.state.spVisibleColumns = { ...this.state.spVisibleColumns, [col]: !this.state.spVisibleColumns[col] };
    }

    spSelectAllColumns(v) {
        this.state.spVisibleColumns = { documentNumber: v, transactionDetails: v, invoiceStatus: v, goodsStatus: v, lastModifiedDate: v };
    }

    spVisibleCount() {
        return Object.values(this.state.spVisibleColumns).filter(Boolean).length;
    }

    async spOpenCreateWithType(type) {
        this.state.spCreateDropdownOpen = false;
        this.state.spCreateDocType = type;
        this.state.spSelectedSupplierId = '';
        this.state.spSelectedSupplierName = '';
        this.state.spSupplierSearch = '';
        this.state.spSupplierList = [];
        this.state.spSupplierDropOpen = false;
        this.state.spShowSupplierModal = true;
        try {
            const res = await this.rpc('/tranzact/sp/companies', { search: '' });
            this.state.spSupplierList = res.companies || [];
        } catch (_) {}
    }

    spToggleSupplierDrop() {
        this.state.spSupplierDropOpen = !this.state.spSupplierDropOpen;
    }

    async spSupplierSearchInput(e) {
        const q = e.target.value;
        this.state.spSupplierSearch = q;
        try {
            const res = await this.rpc('/tranzact/sp/companies', { search: q });
            this.state.spSupplierList = res.companies || [];
        } catch (_) {}
    }

    spSupplierSelect(e) {
        const id = parseInt(e.target.value);
        const found = this.state.spSupplierList.find(c => c.id === id);
        this.state.spSelectedSupplierId = id || '';
        this.state.spSelectedSupplierName = found ? found.name : '';
    }

    spPickSupplier(company) {
        this.state.spSelectedSupplierId = company.id;
        this.state.spSelectedSupplierName = company.name;
        this.state.spSupplierDropOpen = false;
        this.state.spShowSupplierModal = false;
        this.openDocumentForm(this.state.spCreateDocType, company);
    }

    spProceedWithSupplier() {
        if (!this.state.spSelectedSupplierId) {
            this.showToast('Please select a supplier/customer.', 'error');
            return;
        }
        const company = { id: this.state.spSelectedSupplierId, name: this.state.spSelectedSupplierName };
        this.state.spShowSupplierModal = false;
        this.openSpCreateModal(this.state.spCreateDocType);
        this.spSelectCompany(company);
    }

    spAddNewCompanyAndProceed() {
        this.state.spShowSupplierModal = false;
        this.state.spSupplierDropOpen = false;
        this.state.spAddCompanyFromSupplierFlow = true;
        this.openNetworkAddModal();
    }

    async openDocumentForm(type, company) {
        this.state.spShowDocForm = true;
        this.state.spCreateDocType = type;
        this.state.spDocFormSupplier = company;
        this.state.spDocForm = {
            title: '', document_date: new Date().toISOString().split('T')[0],
            delivery_date: '', oc_number: '', indent_number: '',
            payment_term_id: '', store_id: '', store_name: '',
            kind_attention: '', place_of_supply_city: 'Bhopal',
            place_of_supply_state: 'Madhya Pradesh', place_of_supply_country: 'India',
            additional_discount: 0, advance_to_pay: 0, active_tab: '',
        };
        this.state.spDocLines = [{ item_id: '', item_code: '', item_name: '', description: '', hsn_sac_code: '', quantity: '', unit: '', current_stock: 0, price: 0, tax_percent: null }];
        this.state.spExtraCharges = [{ description: '', total: 0, tax_percent: null }];
        try {
            const [initRes, detailRes, uomRes] = await Promise.all([
                this.rpc('/tranzact/sp/form/init', { transaction_type: type }),
                company && company.id ? this.rpc('/tranzact/network/company/detail', { company_id: company.id }) : Promise.resolve({}),
                this.rpc('/tranzact/uom/list', { page: 1, per_page: 500, sort_field: 'name', sort_dir: 'asc', search: {} }),
            ]);
            this.state.spDocFormBuyer = initRes.buyer || {};
            this.state.spDocFormBillingAddress = initRes.billing_address || {};
            this.state.spDocFormDeliveryAddress = initRes.delivery_address || {};
            this.state.spDocFormStores = initRes.stores || [];
            this.state.spDocFormPaymentTerms = initRes.payment_terms || [];
            if (initRes.default_store) {
                this.state.spDocForm = { ...this.state.spDocForm, store_id: initRes.default_store.id, store_name: initRes.default_store.name };
            }
            if (detailRes && detailRes.company) {
                this.state.spDocFormSupplier = detailRes.company;
            }
            this.state.spUomOptions = uomRes && uomRes.records ? uomRes.records : [];
        } catch (_) {}
    }

    updateSpDocForm(key, value) {
        this.state.spDocForm = { ...this.state.spDocForm, [key]: value };
    }

    spDocFormSetStore(storeId) {
        const s = this.state.spDocFormStores.find(x => x.id == storeId);
        this.state.spDocForm = { ...this.state.spDocForm, store_id: storeId, store_name: s ? s.name : '' };
    }

    updateSettingsNewAddress(key, value) {
        this.state.settingsNewAddress = { ...this.state.settingsNewAddress, [key]: value };
    }

    onGstNumberInput(value) {
        const v = value.toUpperCase();
        this.state.settingsNewAddress = { ...this.state.settingsNewAddress, gst_number: v };
        if (v.length === 15) this.settingsFetchGst();
    }

    spIsLastPage() {
        return this.state.spPage >= Math.ceil(this.state.spTotal / this.state.spPerPage);
    }

    spDocFormDocTitle() {
        const labels = {
            purchase_order: 'Purchase Order', sales_order: 'Service Order',
            quotation: 'Order Confirmation', proforma_invoice: 'Service Confirmation',
            sales_invoice: 'Invoice', delivery_challan: 'Adhoc Invoice',
            purchase_invoice: 'Purchase Invoice', sales_return: 'Sales Return',
            purchase_return: 'Purchase Return',
        };
        return labels[this.state.spCreateDocType] || 'Document';
    }

    spDocFormDocPrefix() {
        const prefixes = { purchase_order: 'PO', sales_order: 'SO', quotation: 'QT', proforma_invoice: 'PI', sales_invoice: 'TXIN', delivery_challan: 'DC', purchase_invoice: 'PINV', sales_return: 'SR', purchase_return: 'PR' };
        return prefixes[this.state.spCreateDocType] || 'DOC';
    }

    spDocAddLine() {
        this.state.spDocLines = [...this.state.spDocLines, { item_id: '', item_code: '', item_name: '', description: '', hsn_sac_code: '', quantity: '', unit: '', current_stock: 0, price: 0, tax_percent: null }];
    }

    spDocRemoveLine(idx) {
        if (this.state.spDocLines.length <= 1) return;
        this.state.spDocLines = this.state.spDocLines.filter((_, i) => i !== idx);
    }

    spToggleDocType(dtype, checked) {
        const types = [...(this.state.spLogisticData.document_types || [])];
        if (checked) {
            if (!types.includes(dtype)) types.push(dtype);
        } else {
            const idx = types.indexOf(dtype);
            if (idx > -1) types.splice(idx, 1);
        }
        this.state.spLogisticData = { ...this.state.spLogisticData, document_types: types };
    }

    spCloseLogisticModal() {
        this.state.spLogisticModal = false;
        this.state.spDocTypeExpanded = false;
    }

    spLogisticBack() {
        if (this.state.spDocTypeExpanded) {
            this.state.spDocTypeExpanded = false;
        } else {
            this.state.spLogisticModal = false;
        }
    }

    spCloseTermsModal() {
        this.state.spTermsModal = false;
        this.state.spTermsDocTypeExpanded = false;
    }

    spTermsBack() {
        if (this.state.spTermsDocTypeExpanded) {
            this.state.spTermsDocTypeExpanded = false;
        } else {
            this.state.spTermsModal = false;
        }
    }

    spToggleTermsDocType(dtype, checked) {
        const types = [...(this.state.spTermsData.document_types || [])];
        if (checked) {
            if (!types.includes(dtype)) types.push(dtype);
        } else {
            const idx = types.indexOf(dtype);
            if (idx > -1) types.splice(idx, 1);
        }
        this.state.spTermsData = { ...this.state.spTermsData, document_types: types };
    }

    spToggleAdditionalDropdown(e) {
        e.stopPropagation();
        const wrap = e.currentTarget.closest('.tz-doc-tab-additional-wrap');
        if (!wrap) return;
        const isOpen = wrap.classList.contains('open');
        if (isOpen) {
            wrap.classList.remove('open');
        } else {
            const rect = wrap.getBoundingClientRect();
            const dropdown = wrap.querySelector('.tz-additional-dropdown');
            if (dropdown) {
                dropdown.style.left = rect.left + 'px';
                dropdown.style.top = rect.bottom + 'px';
                dropdown.style.transform = 'none';
            }
            wrap.classList.add('open');
        }
    }

    spSelectAdditionalSubTab(e, sub) {
        e.stopPropagation();
        this.state.spAdditionalSubTab = sub;
        if (sub === 'logistic') {
            this.state.spShowLogistic = !this.state.spShowLogistic;
        } else if (sub === 'terms') {
            this.state.spShowTerms = !this.state.spShowTerms;
        }
        this.updateSpDocForm('active_tab', 'additional');
        const wrap = e.currentTarget.closest('.tz-doc-tab-additional-wrap');
        if (wrap) wrap.classList.remove('open');
    }

    spToggleTaxDropdown(idx) {
        const next = this.state.spTaxDropdownIdx === idx ? null : idx;
        setTimeout(() => { this.state.spTaxDropdownIdx = next; }, 0);
    }

    spSelectTax(idx, val) {
        const lines = [...this.state.spDocLines];
        const current = lines[idx].tax_percent;
        lines[idx] = { ...lines[idx], tax_percent: current === val ? null : val };
        this.state.spDocLines = lines;
        this.state.spTaxDropdownIdx = null;
    }

    spAddExtraCharge() {
        this.state.spExtraCharges = [...this.state.spExtraCharges, { description: '', total: 0, tax_percent: null }];
    }

    spRemoveExtraCharge(idx) {
        const charges = [...this.state.spExtraCharges];
        charges.splice(idx, 1);
        this.state.spExtraCharges = charges;
    }

    spExtraChargeUpdate(idx, field, val) {
        const charges = [...this.state.spExtraCharges];
        charges[idx] = { ...charges[idx], [field]: val };
        this.state.spExtraCharges = charges;
    }

    spToggleExtraTaxDropdown(idx, ev) {
        ev.stopPropagation();
        const next = this.state.spExtraTaxDropdownIdx === idx ? null : idx;
        setTimeout(() => { this.state.spExtraTaxDropdownIdx = next; }, 0);
    }

    spSelectExtraTax(idx, val) {
        const charges = [...this.state.spExtraCharges];
        const current = charges[idx].tax_percent;
        charges[idx] = { ...charges[idx], tax_percent: current === val ? null : val };
        this.state.spExtraCharges = charges;
        this.state.spExtraTaxDropdownIdx = null;
    }

    spCalcExtraChargeTax(charge) {
        return (parseFloat(charge.total) || 0) * (parseFloat(charge.tax_percent) || 0) / 100;
    }

    spCalcExtraChargesTotal() {
        return this.state.spExtraCharges.reduce((s, c) => s + (parseFloat(c.total) || 0) + this.spCalcExtraChargeTax(c), 0);
    }

    spDocLineUpdate(idx, field, val) {
        const lines = [...this.state.spDocLines];
        lines[idx] = { ...lines[idx], [field]: val };
        this.state.spDocLines = lines;
    }

    spDocCalcLineTotal(line) {
        return (parseFloat(line.quantity) || 0) * (parseFloat(line.price) || 0);
    }

    spDocCalcSubtotal() {
        return this.state.spDocLines.reduce((s, l) => s + this.spDocCalcLineTotal(l), 0);
    }

    spDocCalcTax() {
        return this.state.spDocLines.reduce((s, l) => s + (this.spDocCalcLineTotal(l) * (parseFloat(l.tax_percent) || 0) / 100), 0);
    }

    spDocCalcGrandTotal() {
        const sub = this.spDocCalcSubtotal();
        const tax = this.spDocCalcTax();
        const disc = parseFloat(this.state.spDocForm.additional_discount) || 0;
        const extra = this.spCalcExtraChargesTotal();
        return sub + tax - disc + extra;
    }

    async _spLoadItems(query = '') {
        try {
            const res = await this.rpc('/tranzact/sp/items/search', { search: query, limit: 50 });
            this.state.spItemSearchResults = res.items || [];
        } catch (_) {}
    }

    async spDocItemFocus(idx, col) {
        this.state.spItemSearchIdx = idx;
        this.state.spItemSearchCol = col;
        await this._spLoadItems('');
    }

    async spDocItemSearch(idx, query) {
        this.state.spItemSearchIdx = idx;
        this.state.spItemSearchCol = 'id';
        const lines = [...this.state.spDocLines];
        lines[idx] = { ...lines[idx], item_code: query, item_id: '' };
        this.state.spDocLines = lines;
        await this._spLoadItems(query);
    }

    async spDocItemSearchDesc(idx, query) {
        this.state.spItemSearchIdx = idx;
        this.state.spItemSearchCol = 'desc';
        const lines = [...this.state.spDocLines];
        lines[idx] = { ...lines[idx], item_name: query };
        this.state.spDocLines = lines;
        await this._spLoadItems(query);
    }

    spDocHandleAttachment(e) {
        const files = Array.from(e.target.files || []);
        const existing = this.state.spDocAttachments;
        const remaining = 6 - existing.length;
        const toAdd = files.slice(0, remaining).map(f => {
            const kb = f.size / 1024;
            const size_label = kb < 1024 ? kb.toFixed(1) + ' KB' : (kb / 1024).toFixed(1) + ' MB';
            return { name: f.name, size: f.size, size_label };
        });
        this.state.spDocAttachments = [...existing, ...toAdd];
        e.target.value = '';
    }

    spDocRemoveAttachment(idx) {
        const atts = [...this.state.spDocAttachments];
        atts.splice(idx, 1);
        this.state.spDocAttachments = atts;
    }

    spDocItemPick(idx, item) {
        const lines = [...this.state.spDocLines];
        lines[idx] = {
            ...lines[idx],
            item_id: item.id,
            item_code: item.item_code,
            item_name: item.name,
            description: item.description || '',
            hsn_sac_code: item.hsn_code || '',
            unit: item.unit || '',
            current_stock: item.current_stock || 0,
            price: item.default_price || 0,
            tax_percent: item.tax || '',
        };
        this.state.spDocLines = lines;
        this.state.spItemSearchResults = [];
        this.state.spItemSearchIdx = null;
        this.state.spItemSearchCol = null;
    }

    async spDocSaveDraft() {
        const f = this.state.spDocForm;
        const supplier = this.state.spDocFormSupplier;
        if (!supplier || !supplier.id) { this.showToast('No supplier/customer selected.', 'error'); return; }
        try {
            const res = await this.rpc('/tranzact/sp/document/create', {
                company_id: supplier.id,
                transaction_type: this.state.spCreateDocType,
                title: f.title,
                document_date: f.document_date,
                delivery_date: f.delivery_date,
                oc_number: f.oc_number,
                indent_number: f.indent_number,
                payment_term_id: f.payment_term_id || null,
                store_id: f.store_id || null,
                kind_attention: f.kind_attention,
                place_of_supply_city: f.place_of_supply_city,
                place_of_supply_state: f.place_of_supply_state,
                place_of_supply_country: f.place_of_supply_country,
                additional_discount: f.additional_discount,
                advance_to_pay: f.advance_to_pay,
                total_amount: this.spDocCalcGrandTotal(),
                invoice_status: 'invoice_pending',
                goods_status: 'pending',
                status: 'draft',
                line_items: this.state.spDocLines,
            });
            this.state.spShowDocForm = false;
            this.showToast(`${this.spDocFormDocTitle()} ${res.name} saved as draft.`, 'success');
            this.loadSpDocuments();
        } catch (_) {
            this.showToast('Failed to save document.', 'error');
        }
    }

    spSupplierModalLabel() {
        const purchaseTypes = ['purchase_order', 'purchase_invoice', 'purchase_return'];
        return purchaseTypes.includes(this.state.spCreateDocType) ? 'Supplier' : 'Customer';
    }

    openSpCreateModal(transactionType = 'sales_order') {
        this.state.spCreateForm = {
            company_id: '', company_name: '',
            transaction_type: transactionType,
            transaction_details: '',
            invoice_status: 'invoice_pending',
            goods_status: 'pending',
            total_amount: 0, notes: '',
        };
        this.state.spCompanySearch = '';
        this.state.spCompanySuggestions = [];
        this.state.spShowCreateModal = true;
    }

    closeSpCreateModal() {
        this.state.spShowCreateModal = false;
    }

    async spSearchCompany(e) {
        const q = e.target.value;
        this.state.spCompanySearch = q;
        this.state.spCreateForm.company_name = q;
        this.state.spCreateForm.company_id = '';
        if (q.length < 1) { this.state.spCompanySuggestions = []; return; }
        try {
            const res = await this.rpc('/tranzact/sp/companies', { search: q });
            this.state.spCompanySuggestions = res.companies || [];
        } catch (_) {}
    }

    spSelectCompany(company) {
        this.state.spCreateForm.company_id = company.id;
        this.state.spCreateForm.company_name = company.name;
        this.state.spCompanySearch = company.name;
        this.state.spCompanySuggestions = [];
    }

    async saveSpDocument() {
        const f = this.state.spCreateForm;
        if (!f.company_id) { this.showToast('Please select a company.', 'error'); return; }
        if (!f.transaction_type) { this.showToast('Please select a transaction type.', 'error'); return; }
        try {
            await this.rpc('/tranzact/sp/document/create', {
                company_id: f.company_id,
                transaction_type: f.transaction_type,
                transaction_details: f.transaction_details,
                invoice_status: f.invoice_status,
                goods_status: f.goods_status,
                total_amount: parseFloat(f.total_amount) || 0,
                notes: f.notes,
            });
            this.state.spShowCreateModal = false;
            this.state.spPage = 1;
            await this.loadSpDocuments();
            this.showToast('Document created.', 'success');
        } catch (e) {
            this.showToast('Failed to create document.', 'error');
        }
    }

    async deleteSpDocument(docId) {
        if (!confirm('Delete this document?')) return;
        try {
            await this.rpc('/tranzact/sp/document/delete', { document_id: docId });
            await this.loadSpDocuments();
            this.showToast('Document deleted.', 'success');
        } catch (e) {
            this.showToast('Failed to delete document.', 'error');
        }
    }
}

registry.category("actions").add("tranzact_inventory_action", InventoryApp);
