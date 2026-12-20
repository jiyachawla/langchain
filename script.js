/* =========================================================
   VoltAI Store — Frontend Application Logic
   Connects to FastAPI /products and /chat endpoints
   Uses ONLY real data from products.csv (no fake products)
   ========================================================= */

const API_BASE = window.location.protocol === "file:" ? "http://127.0.0.1:8000" : "";
const PAGE_SIZE = 24;
const CART_KEY = "voltai_cart_v1";

const FALLBACK_IMG =
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
            <rect width="320" height="320" fill="#f1f5f9"/>
            <g fill="none" stroke="#94a3b8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" transform="translate(112 112)">
                <rect x="6" y="18" width="84" height="60" rx="8"/>
                <circle cx="32" cy="40" r="7"/>
                <path d="m14 68 22-20 18 16 14-12 18 16"/>
            </g>
        </svg>`
    );

const state = {
    allProducts: [],
    filtered: [],
    visibleCount: PAGE_SIZE,
    searchQuery: "",
    activeCategory: "all",
    priceRange: "all",
    sortBy: "featured",
    heroItems: [],
    activeHeroIdx: 0,
    cart: loadCart(),
    sending: false,
};

// DOM Elements
const els = {
    navbar: document.getElementById("navbar"),
    mobileMenuBtn: document.getElementById("mobile-menu-btn"),
    navLinks: document.getElementById("nav-links"),
    navSearchTrigger: document.getElementById("nav-search-trigger"),
    heroShowcase: document.getElementById("hero-showcase"),
    statProducts: document.getElementById("stat-products"),
    statCategories: document.getElementById("stat-categories"),
    statRating: document.getElementById("stat-rating"),
    statPriceRange: document.getElementById("stat-price-range"),
    featuredList: document.getElementById("featured-list"),
    productList: document.getElementById("product-list"),
    resultsSummary: document.getElementById("results-summary"),
    searchInput: document.getElementById("search-input"),
    searchClear: document.getElementById("search-clear"),
    priceFilter: document.getElementById("price-filter"),
    sortSelect: document.getElementById("sort-select"),
    categoryPills: document.getElementById("category-pills"),
    emptyState: document.getElementById("empty-state"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    askAiEmptyBtn: document.getElementById("ask-ai-empty-btn"),
    loadMoreWrap: document.getElementById("load-more-wrap"),
    loadMoreBtn: document.getElementById("load-more-btn"),
    loadMoreMeta: document.getElementById("load-more-meta"),
    chatForm: document.getElementById("chat-form"),
    questionInput: document.getElementById("question"),
    sendBtn: document.getElementById("send-btn"),
    chatMessages: document.getElementById("chat-messages"),
    clearChatBtn: document.getElementById("clear-chat-btn"),
    fabAi: document.getElementById("fab-ai"),
    aiSection: document.getElementById("ai-assistant"),
    modal: document.getElementById("product-modal"),
    modalBody: document.getElementById("modal-body"),
    modalClose: document.getElementById("modal-close"),
    cartToggle: document.getElementById("cart-toggle"),
    cartDrawer: document.getElementById("cart-drawer"),
    cartBackdrop: document.getElementById("cart-backdrop"),
    cartClose: document.getElementById("cart-close"),
    cartItems: document.getElementById("cart-items"),
    cartSubtotal: document.getElementById("cart-subtotal"),
    cartCount: document.getElementById("cart-count"),
    drawerItemCount: document.getElementById("drawer-item-count"),
    checkoutBtn: document.getElementById("checkout-btn"),
    clearCartBtn: document.getElementById("clear-cart-btn"),
    toast: document.getElementById("toast"),
};

// =========================================================
// Utility Helpers
// =========================================================

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function safeImageUrl(url) {
    if (typeof url !== "string") return FALLBACK_IMG;
    const trimmed = url.trim();
    if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
        return trimmed;
    }
    return FALLBACK_IMG;
}

function formatPrice(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return "N/A";
    return "$" + num.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function formatCount(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return "";
    if (num >= 1000) return (num / 1000).toFixed(num >= 10000 ? 0 : 1) + "k";
    return String(num);
}

function renderStars(rating) {
    const num = Math.max(0, Math.min(5, Number(rating) || 0));
    const full = Math.round(num);
    let out = "";
    for (let i = 1; i <= 5; i++) {
        out += i <= full ? "★" : "☆";
    }
    return out;
}

function productKey(product) {
    return product.parent_asin || product.title;
}

function findProductByKey(key) {
    return state.allProducts.find((p) => productKey(p) === key) || null;
}

let toastTimer = null;
function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        els.toast.hidden = true;
    }, 2400);
}

function loadCart() {
    try {
        const raw = localStorage.getItem(CART_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveCart() {
    try {
        localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch {
        // Ignore storage errors
    }
}

// =========================================================
// Load Real Products from FastAPI /products
// =========================================================

async function loadProducts() {
    try {
        const response = await fetch(`${API_BASE}/products`);
        if (!response.ok) {
            throw new Error(`Server returned ${response.status}`);
        }
        const data = await response.json();
        state.allProducts = Array.isArray(data) ? data : [];

        if (!state.allProducts.length) {
            els.productList.innerHTML = "";
            els.resultsSummary.textContent = "0 products available";
            els.emptyState.hidden = false;
            return;
        }

        updateHeroStats();
        renderHeroShowcase();
        renderFeaturedPicks();
        renderCategoryPills();
        applyFilters();
        renderCart();
    } catch (err) {
        console.error("Failed to load products:", err);
        els.resultsSummary.textContent = "Unable to connect to /products";
        els.heroShowcase.innerHTML = `
            <div style="text-align:center; padding:48px 20px; color:rgba(255,255,255,0.75);">
                <p style="font-weight:700; color:#fff; margin-bottom:8px;">Backend offline</p>
                <p style="font-size:0.88rem;">Start FastAPI with <code>uvicorn app:app --reload</code> to load live electronics.</p>
            </div>
        `;
        els.featuredList.innerHTML = "";
        els.productList.innerHTML = `
            <div class="empty-state" style="grid-column:1 / -1;">
                <h3>Products could not be loaded</h3>
                <p>Make sure your FastAPI server is running and serving <code>/products</code>.</p>
                <button type="button" class="btn btn-primary" onclick="location.reload()">Retry</button>
            </div>
        `;
    }
}

// =========================================================
// Hero Stats & Interactive Real Showcase
// =========================================================

function updateHeroStats() {
    const products = state.allProducts;
    const categories = new Set(products.map((p) => p.main_category).filter(Boolean));
    const ratings = products.map((p) => Number(p.average_rating)).filter((n) => Number.isFinite(n) && n > 0);
    const prices = products.map((p) => Number(p.price_numeric ?? p.price)).filter((n) => Number.isFinite(n) && n > 0);

    const avgRating = ratings.length
        ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)
        : "N/A";
    const minPrice = prices.length ? Math.floor(Math.min(...prices)) : 0;
    const maxPrice = prices.length ? Math.round(Math.max(...prices)) : 0;

    els.statProducts.textContent = products.length.toLocaleString();
    els.statCategories.textContent = categories.size.toLocaleString();
    els.statRating.textContent = `${avgRating} ★`;
    els.statPriceRange.textContent = `$${minPrice}–$${maxPrice.toLocaleString()}`;
}

function pickHeroItems() {
    // Select 3 distinct high-rated, well-reviewed real products with images from different categories
    const candidates = [...state.allProducts]
        .filter((p) => p.image && Number(p.average_rating) >= 4.4)
        .sort((a, b) => (b.rating_number || 0) - (a.rating_number || 0));

    const picked = [];
    const usedCats = new Set();
    for (const p of candidates) {
        if (!usedCats.has(p.main_category)) {
            picked.push(p);
            usedCats.add(p.main_category);
        }
        if (picked.length === 3) break;
    }

    if (picked.length < 3) {
        for (const p of state.allProducts) {
            if (!picked.includes(p)) picked.push(p);
            if (picked.length === 3) break;
        }
    }
    return picked;
}

function renderHeroShowcase() {
    state.heroItems = pickHeroItems();
    if (!state.heroItems.length) return;
    updateHeroCard(state.activeHeroIdx);
}

function updateHeroCard(idx) {
    state.activeHeroIdx = idx;
    const item = state.heroItems[idx];
    if (!item) return;

    const key = escapeHtml(productKey(item));
    const ratingText = Number(item.average_rating || 0).toFixed(1);
    const reviewsText = item.rating_number ? `(${formatCount(item.rating_number)})` : "";

    const thumbsHtml = state.heroItems
        .map((p, i) => `
            <button type="button" class="showcase-thumb ${i === idx ? "active" : ""}" data-hero-idx="${i}" aria-label="Show ${escapeHtml(p.title)}">
                <img src="${escapeHtml(safeImageUrl(p.image))}" alt="${escapeHtml(p.title)}" onerror="this.src='${FALLBACK_IMG}'">
                <div class="showcase-thumb-text">
                    <span class="showcase-thumb-price">${formatPrice(p.price_numeric ?? p.price)}</span>
                    <span class="showcase-thumb-name">${escapeHtml(p.store || p.main_category || "Featured")}</span>
                </div>
            </button>
        `)
        .join("");

    els.heroShowcase.innerHTML = `
        <div class="showcase-main" data-open-key="${key}">
            <div class="showcase-img-wrap">
                <span class="showcase-chip">${escapeHtml(item.main_category || "Featured")}</span>
                <img src="${escapeHtml(safeImageUrl(item.image))}" alt="${escapeHtml(item.title)}" onerror="this.src='${FALLBACK_IMG}'">
            </div>
            <div class="showcase-meta">
                <span class="showcase-store">${escapeHtml(item.store || "Electronics")}</span>
                <span class="showcase-rating">★ ${ratingText} <span style="color:rgba(203,213,225,0.7);font-weight:400;">${reviewsText}</span></span>
            </div>
            <h3 class="showcase-title">${escapeHtml(item.title)}</h3>
            <div class="showcase-footer">
                <span class="showcase-price">${formatPrice(item.price_numeric ?? item.price)}</span>
                <button type="button" class="btn btn-primary" style="padding:9px 16px;font-size:0.84rem;" data-open-key="${key}">
                    View Product
                </button>
            </div>
        </div>
        <div class="showcase-thumbs">${thumbsHtml}</div>
    `;
}

// =========================================================
// Featured Top-Rated Strip
// =========================================================

function renderFeaturedPicks() {
    const top = [...state.allProducts]
        .filter((p) => Number(p.average_rating) >= 4.5 && (p.rating_number || 0) >= 50)
        .sort((a, b) => (b.average_rating - a.average_rating) || ((b.rating_number || 0) - (a.rating_number || 0)))
        .slice(0, 4);

    const picks = top.length >= 4 ? top : state.allProducts.slice(0, 4);
    els.featuredList.innerHTML = picks.map(createProductCardHtml).join("");
}

// =========================================================
// Category Pills & Filtering
// =========================================================

function renderCategoryPills() {
    const counts = new Map();
    for (const p of state.allProducts) {
        const cat = p.main_category || "Electronics";
        counts.set(cat, (counts.get(cat) || 0) + 1);
    }

    const sortedCats = [...counts.entries()].sort((a, b) => b[1] - a[1]);

    let html = `<button type="button" class="pill ${state.activeCategory === "all" ? "active" : ""}" data-category="all">
        All Products <span class="pill-count">${state.allProducts.length}</span>
    </button>`;

    for (const [cat, count] of sortedCats) {
        const active = state.activeCategory === cat ? "active" : "";
        html += `<button type="button" class="pill ${active}" data-category="${escapeHtml(cat)}">
            ${escapeHtml(cat)} <span class="pill-count">${count}</span>
        </button>`;
    }

    els.categoryPills.innerHTML = html;
}

function applyFilters({ resetPage = true } = {}) {
    if (resetPage) state.visibleCount = PAGE_SIZE;

    const query = state.searchQuery.trim().toLowerCase();
    const [minStr, maxStr] = state.priceRange === "all" ? [null, null] : state.priceRange.split("-");
    const minPrice = minStr !== null ? Number(minStr) : null;
    const maxPrice = maxStr !== null ? Number(maxStr) : null;

    let result = state.allProducts.filter((p) => {
        if (state.activeCategory !== "all" && p.main_category !== state.activeCategory) {
            return false;
        }
        const price = Number(p.price_numeric ?? p.price) || 0;
        if (minPrice !== null && price < minPrice) return false;
        if (maxPrice !== null && price > maxPrice) return false;

        if (query) {
            const haystack = [
                p.title,
                p.store,
                p.main_category,
                ...(Array.isArray(p.categories) ? p.categories : []),
            ].join(" ").toLowerCase();
            if (!haystack.includes(query)) return false;
        }
        return true;
    });

    if (state.sortBy === "price_asc") {
        result.sort((a, b) => (a.price_numeric ?? a.price) - (b.price_numeric ?? b.price));
    } else if (state.sortBy === "price_desc") {
        result.sort((a, b) => (b.price_numeric ?? b.price) - (a.price_numeric ?? a.price));
    } else if (state.sortBy === "rating_desc") {
        result.sort((a, b) => (b.average_rating - a.average_rating) || ((b.rating_number || 0) - (a.rating_number || 0)));
    } else if (state.sortBy === "reviews_desc") {
        result.sort((a, b) => ((b.rating_number || 0) - (a.rating_number || 0)) || (b.average_rating - a.average_rating));
    }

    state.filtered = result;
    renderProductGrid();
}

function createProductCardHtml(product) {
    const key = escapeHtml(productKey(product));
    const title = escapeHtml(product.title);
    const store = escapeHtml(product.store || "Electronics");
    const cat = escapeHtml(product.main_category || "Electronics");
    const img = escapeHtml(safeImageUrl(product.image));
    const price = formatPrice(product.price_numeric ?? product.price);
    const rating = Number(product.average_rating || 0);
    const ratingDisplay = rating ? rating.toFixed(1) : "N/A";
    const reviewLabel = product.rating_number ? `(${formatCount(product.rating_number)})` : "";

    return `
        <article class="product-card">
            <div class="product-media" data-open-key="${key}">
                <span class="product-cat-badge">${cat}</span>
                <img src="${img}" alt="${title}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
            </div>
            <div class="product-body">
                <span class="product-store">${store}</span>
                <h3 class="product-title" data-open-key="${key}" title="${title}">${title}</h3>
                <div class="product-rating-row" aria-label="Rated ${ratingDisplay} out of 5">
                    <span class="stars" aria-hidden="true">${renderStars(rating)}</span>
                    <span class="rating-value">${ratingDisplay}</span>
                    <span class="rating-count">${reviewLabel}</span>
                </div>
                <div class="product-footer">
                    <span class="product-price">${price}</span>
                    <div class="card-actions">
                        <button type="button" class="btn-card btn-info" data-open-key="${key}" aria-label="View details for ${title}">
                            Details
                        </button>
                        <button type="button" class="btn-card btn-add" data-add-key="${key}" aria-label="Add ${title} to cart">
                            + Add
                        </button>
                    </div>
                </div>
            </div>
        </article>
    `;
}

function renderProductGrid() {
    const total = state.filtered.length;
    const shown = state.filtered.slice(0, state.visibleCount);

    els.resultsSummary.textContent =
        total === state.allProducts.length
            ? `Showing ${shown.length} of ${total} products`
            : `${total} match${total === 1 ? "" : "es"} found (showing ${shown.length})`;

    if (!total) {
        els.productList.innerHTML = "";
        els.emptyState.hidden = false;
        els.loadMoreWrap.hidden = true;
        return;
    }

    els.emptyState.hidden = true;
    els.productList.innerHTML = shown.map(createProductCardHtml).join("");

    if (shown.length < total) {
        const remaining = total - shown.length;
        els.loadMoreWrap.hidden = false;
        els.loadMoreBtn.textContent = `Load More (${Math.min(PAGE_SIZE, remaining)} more)`;
        els.loadMoreMeta.textContent = `Viewing ${shown.length} of ${total} electronics products`;
    } else {
        els.loadMoreWrap.hidden = true;
    }
}

// =========================================================
// Quick-View Product Modal
// =========================================================

function openProductModal(key) {
    const product = findProductByKey(key);
    if (!product) return;

    const gallery = Array.isArray(product.gallery) && product.gallery.length
        ? product.gallery
        : [product.image];

    const thumbsHtml = gallery.length > 1
        ? `<div class="modal-thumbs">
            ${gallery.map((url, idx) => `
                <button type="button" class="modal-thumb ${idx === 0 ? "active" : ""}" data-modal-img="${escapeHtml(safeImageUrl(url))}" aria-label="View image ${idx + 1}">
                    <img src="${escapeHtml(safeImageUrl(url))}" alt="" onerror="this.src='${FALLBACK_IMG}'">
                </button>
            `).join("")}
        </div>`
        : "";

    const featuresHtml = Array.isArray(product.features) && product.features.length
        ? `
            <p class="modal-section-title">Key Features</p>
            <ul class="modal-features">
                ${product.features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}
            </ul>
        `
        : "";

    const descHtml = product.description
        ? `
            <p class="modal-section-title">Description</p>
            <p class="modal-desc">${escapeHtml(product.description)}</p>
        `
        : "";

    const ratingDisplay = Number(product.average_rating || 0).toFixed(1);
    const reviewsText = product.rating_number ? `${product.rating_number.toLocaleString()} ratings` : "";
    const pKey = escapeHtml(productKey(product));

    els.modalBody.innerHTML = `
        <div class="modal-grid">
            <div>
                <div class="modal-stage">
                    <img id="modal-main-img" src="${escapeHtml(safeImageUrl(gallery[0]))}" alt="${escapeHtml(product.title)}" onerror="this.src='${FALLBACK_IMG}'">
                </div>
                ${thumbsHtml}
            </div>
            <div>
                <p class="modal-eyebrow">${escapeHtml(product.store || "Electronics")} &middot; ${escapeHtml(product.main_category || "")}</p>
                <h2 class="modal-title" id="modal-title">${escapeHtml(product.title)}</h2>
                <div class="modal-rating-row">
                    <span class="stars">${renderStars(product.average_rating)}</span>
                    <strong>${ratingDisplay}</strong>
                    <span class="rating-count">${reviewsText}</span>
                    ${product.parent_asin ? `<span class="modal-asin">ASIN: ${escapeHtml(product.parent_asin)}</span>` : ""}
                </div>
                <div class="modal-price">${formatPrice(product.price_numeric ?? product.price)}</div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-primary" data-add-key="${pKey}">Add to Cart</button>
                    <button type="button" class="btn btn-secondary" data-ask-product="${escapeHtml(product.title)}">Ask AI About This</button>
                </div>
                ${featuresHtml}
                ${descHtml}
            </div>
        </div>
    `;

    els.modal.hidden = false;
    document.body.style.overflow = "hidden";
}

function closeProductModal() {
    els.modal.hidden = true;
    document.body.style.overflow = "";
}

// =========================================================
// Shopping Cart Drawer
// =========================================================

function addToCart(key) {
    const product = findProductByKey(key);
    if (!product) return;

    const existing = state.cart.find((item) => item.key === key);
    if (existing) {
        existing.qty += 1;
    } else {
        state.cart.push({
            key,
            title: product.title,
            price: Number(product.price_numeric ?? product.price) || 0,
            image: safeImageUrl(product.image),
            qty: 1,
        });
    }

    saveCart();
    renderCart();
    showToast("Added to cart");
}

function updateCartQty(key, delta) {
    const item = state.cart.find((c) => c.key === key);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) {
        state.cart = state.cart.filter((c) => c.key !== key);
    }
    saveCart();
    renderCart();
}

function removeFromCart(key) {
    state.cart = state.cart.filter((c) => c.key !== key);
    saveCart();
    renderCart();
}

function renderCart() {
    const totalQty = state.cart.reduce((sum, i) => sum + i.qty, 0);
    const subtotal = state.cart.reduce((sum, i) => sum + i.price * i.qty, 0);

    els.cartCount.textContent = String(totalQty);
    els.drawerItemCount.textContent = String(totalQty);
    els.cartSubtotal.textContent = formatPrice(subtotal);

    if (!state.cart.length) {
        els.cartItems.innerHTML = `
            <div class="cart-empty">
                <strong>Your cart is empty</strong>
                <p>Explore the catalog or ask our AI assistant to discover great electronics.</p>
            </div>
        `;
        return;
    }

    els.cartItems.innerHTML = state.cart
        .map((item) => {
            const k = escapeHtml(item.key);
            return `
                <div class="cart-item">
                    <img src="${escapeHtml(safeImageUrl(item.image))}" alt="${escapeHtml(item.title)}" onerror="this.src='${FALLBACK_IMG}'">
                    <div class="cart-item-info">
                        <div class="cart-item-title">${escapeHtml(item.title)}</div>
                        <div class="cart-item-price">${formatPrice(item.price)}</div>
                        <div class="cart-item-controls">
                            <div class="qty-group">
                                <button type="button" class="qty-btn" data-qty-key="${k}" data-qty-delta="-1" aria-label="Decrease quantity">&minus;</button>
                                <span>${item.qty}</span>
                                <button type="button" class="qty-btn" data-qty-key="${k}" data-qty-delta="1" aria-label="Increase quantity">+</button>
                            </div>
                            <button type="button" class="remove-btn" data-remove-key="${k}">Remove</button>
                        </div>
                    </div>
                </div>
            `;
        })
        .join("");
}

function openCart() {
    els.cartBackdrop.hidden = false;
    els.cartDrawer.classList.add("open");
    els.cartDrawer.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
}

function closeCart() {
    els.cartBackdrop.hidden = true;
    els.cartDrawer.classList.remove("open");
    els.cartDrawer.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
}

// =========================================================
// AI Shopping Assistant Chat (FastAPI POST /chat)
// =========================================================

function scrollChatToBottom() {
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function matchProductByName(name) {
    const clean = name.toLowerCase().trim();
    if (!clean) return null;

    let exact = state.allProducts.find((p) => p.title.toLowerCase() === clean);
    if (exact) return exact;

    let partial = state.allProducts.find(
        (p) => p.title.toLowerCase().includes(clean) || clean.includes(p.title.toLowerCase().slice(0, 28))
    );
    if (partial) return partial;

    // Fallback word overlap matching
    const words = clean.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    if (!words.length) return null;

    let best = null;
    let bestScore = 0;
    for (const p of state.allProducts) {
        const titleLower = p.title.toLowerCase();
        const score = words.filter((w) => titleLower.includes(w)).length / words.length;
        if (score > bestScore && score >= 0.6) {
            bestScore = score;
            best = p;
        }
    }
    return best;
}

function formatAiResponseHtml(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return "<p>No response received.</p>";

    // Parse structured entries from app.py prompt:
    // 1. Product Name: ...\n   Price: ...\n   Rating: ...
    const entryRegex = /(\d+)\.\s*Product Name:\s*(.+?)\s*(?:\n\s*Price:\s*(.+?))?\s*(?:\n\s*Rating:\s*(.+?))?(?=\n\s*\d+\.\s*Product Name:|\s*$)/gis;
    const items = [];
    let match;
    while ((match = entryRegex.exec(text)) !== null) {
        const name = (match[2] || "").replace(/\*\*/g, "").trim();
        const price = (match[3] || "").replace(/\*\*/g, "").trim();
        const rating = (match[4] || "").replace(/\*\*/g, "").trim();
        if (name) {
            items.push({ rank: match[1], name, price, rating });
        }
    }

    if (items.length) {
        const cardsHtml = items
            .map((entry) => {
                const matched = matchProductByName(entry.name);
                const thumbHtml = matched
                    ? `<img class="ai-product-thumb" src="${escapeHtml(safeImageUrl(matched.image))}" alt="" onerror="this.src='${FALLBACK_IMG}'">`
                    : `<span class="ai-product-rank">${escapeHtml(entry.rank)}</span>`;
                const viewBtn = matched
                    ? `<button type="button" class="ai-view-btn" data-open-key="${escapeHtml(productKey(matched))}">View</button>`
                    : "";
                const priceDisplay = entry.price
                    ? escapeHtml(entry.price.startsWith("$") ? entry.price : `$${entry.price.replace(/^\$/, "")}`)
                    : matched
                        ? formatPrice(matched.price_numeric ?? matched.price)
                        : "N/A";
                const ratingDisplay = entry.rating
                    ? escapeHtml(entry.rating)
                    : matched
                        ? String(matched.average_rating)
                        : "N/A";

                return `
                    <div class="ai-product-item">
                        ${thumbHtml}
                        <div class="ai-product-info">
                            <div class="ai-product-name">${escapeHtml(entry.name)}</div>
                            <div class="ai-product-meta">
                                <span>${priceDisplay}</span>
                                <span>★ ${ratingDisplay}</span>
                            </div>
                        </div>
                        ${viewBtn}
                    </div>
                `;
            })
            .join("");

        return `
            <div class="ai-results-heading">Here are your matching products:</div>
            <div class="ai-product-list">${cardsHtml}</div>
        `;
    }

    // Safe fallback preserving line breaks
    return `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>`;
}

function appendMessage(role, html, extraClass = "") {
    const wrapper = document.createElement("div");
    wrapper.className = `msg msg-${role} ${extraClass}`.trim();

    const avatar = document.createElement("div");
    avatar.className = "msg-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = role === "user" ? "You" : "AI";

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.innerHTML = html;

    wrapper.appendChild(avatar);
    wrapper.appendChild(bubble);
    els.chatMessages.appendChild(wrapper);
    scrollChatToBottom();
    return wrapper;
}

async function sendMessage(presetText = null) {
    if (state.sending) return;

    const question = (presetText !== null ? presetText : els.questionInput.value).trim();
    if (!question) {
        showToast("Please enter a question for the AI assistant.");
        els.questionInput.focus();
        return;
    }

    state.sending = true;
    els.sendBtn.disabled = true;
    if (presetText === null) els.questionInput.value = "";

    appendMessage("user", `<p>${escapeHtml(question)}</p>`);

    const typingEl = appendMessage(
        "ai",
        `<div class="typing-dots" aria-label="AI is thinking"><span></span><span></span><span></span></div>`
    );

    try {
        const response = await fetch(`${API_BASE}/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question }),
        });

        const data = await response.json();
        typingEl.remove();

        if (data.error) {
            appendMessage("ai", `<p>${escapeHtml(data.error)}</p>`, "msg-error");
        } else if (data.answer) {
            appendMessage("ai", formatAiResponseHtml(data.answer));
        } else {
            appendMessage("ai", `<p>No answer returned from the server.</p>`, "msg-error");
        }
    } catch (err) {
        console.error("Chat error:", err);
        typingEl.remove();
        appendMessage(
            "ai",
            `<p>Could not reach the FastAPI <code>/chat</code> endpoint. Please make sure the server is running.</p>`,
            "msg-error"
        );
    } finally {
        state.sending = false;
        els.sendBtn.disabled = false;
        els.questionInput.focus();
    }
}

// =========================================================
// Event Listeners & Interactions
// =========================================================

// Scroll elevation for navbar
window.addEventListener("scroll", () => {
    els.navbar.classList.toggle("scrolled", window.scrollY > 12);
}, { passive: true });

// Hide floating AI button when AI section is visible
if ("IntersectionObserver" in window && els.aiSection) {
    const observer = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                els.fabAi.classList.toggle("hidden", entry.isIntersecting);
            });
        },
        { threshold: 0.15 }
    );
    observer.observe(els.aiSection);
}

// Mobile navigation toggle
els.mobileMenuBtn.addEventListener("click", () => {
    const isOpen = els.navLinks.classList.toggle("open");
    els.mobileMenuBtn.setAttribute("aria-expanded", String(isOpen));
});

els.navLinks.addEventListener("click", (e) => {
    if (e.target.tagName === "A") {
        els.navLinks.classList.remove("open");
        els.mobileMenuBtn.setAttribute("aria-expanded", "false");
    }
});

// Quick search trigger from navbar + "/" keyboard shortcut
els.navSearchTrigger.addEventListener("click", () => {
    document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    setTimeout(() => els.searchInput.focus(), 320);
});

document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
        setTimeout(() => els.searchInput.focus(), 200);
    }
    if (e.key === "Escape") {
        if (!els.modal.hidden) closeProductModal();
        if (els.cartDrawer.classList.contains("open")) closeCart();
    }
});

// Search, filter & sort controls
els.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    els.searchClear.hidden = !state.searchQuery;
    applyFilters();
});

els.searchClear.addEventListener("click", () => {
    state.searchQuery = "";
    els.searchInput.value = "";
    els.searchClear.hidden = true;
    applyFilters();
    els.searchInput.focus();
});

els.priceFilter.addEventListener("change", (e) => {
    state.priceRange = e.target.value;
    applyFilters();
});

els.sortSelect.addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    applyFilters();
});

els.categoryPills.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-category]");
    if (!pill) return;
    state.activeCategory = pill.dataset.category;
    document.querySelectorAll("#category-pills .pill").forEach((el) => {
        el.classList.toggle("active", el === pill);
    });
    applyFilters();
});

els.resetFiltersBtn.addEventListener("click", () => {
    state.searchQuery = "";
    state.activeCategory = "all";
    state.priceRange = "all";
    state.sortBy = "featured";
    els.searchInput.value = "";
    els.searchClear.hidden = true;
    els.priceFilter.value = "all";
    els.sortSelect.value = "featured";
    renderCategoryPills();
    applyFilters();
});

els.askAiEmptyBtn.addEventListener("click", () => {
    const q = state.searchQuery.trim()
        ? `Recommend products related to ${state.searchQuery.trim()}`
        : "Recommend your top rated electronics";
    els.aiSection.scrollIntoView({ behavior: "smooth" });
    setTimeout(() => sendMessage(q), 350);
});

els.loadMoreBtn.addEventListener("click", () => {
    state.visibleCount += PAGE_SIZE;
    applyFilters({ resetPage: false });
});

// Chat events
els.chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
});

els.clearChatBtn.addEventListener("click", () => {
    els.chatMessages.innerHTML = `
        <div class="msg msg-ai">
            <div class="msg-avatar" aria-hidden="true">AI</div>
            <div class="msg-bubble">
                <p>Chat cleared! What electronics would you like to explore next?</p>
            </div>
        </div>
    `;
});

document.querySelectorAll(".prompt-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
        const prompt = chip.dataset.prompt;
        if (prompt) sendMessage(prompt);
    });
});

// Delegated clicks for products, hero showcase, modal & cart
document.addEventListener("click", (e) => {
    const heroThumb = e.target.closest("[data-hero-idx]");
    if (heroThumb) {
        updateHeroCard(Number(heroThumb.dataset.heroIdx));
        return;
    }

    const addBtn = e.target.closest("[data-add-key]");
    if (addBtn) {
        e.stopPropagation();
        addToCart(addBtn.dataset.addKey);
        return;
    }

    const openBtn = e.target.closest("[data-open-key]");
    if (openBtn) {
        openProductModal(openBtn.dataset.openKey);
        return;
    }

    const modalThumb = e.target.closest("[data-modal-img]");
    if (modalThumb) {
        const mainImg = document.getElementById("modal-main-img");
        if (mainImg) mainImg.src = modalThumb.dataset.modalImg;
        document.querySelectorAll(".modal-thumb").forEach((t) => t.classList.remove("active"));
        modalThumb.classList.add("active");
        return;
    }

    const askProd = e.target.closest("[data-ask-product]");
    if (askProd) {
        const name = askProd.dataset.askProduct;
        closeProductModal();
        els.aiSection.scrollIntoView({ behavior: "smooth" });
        setTimeout(() => sendMessage(`Tell me about alternatives similar to ${name.slice(0, 80)}`), 380);
        return;
    }

    const qtyBtn = e.target.closest("[data-qty-key]");
    if (qtyBtn) {
        updateCartQty(qtyBtn.dataset.qtyKey, Number(qtyBtn.dataset.qtyDelta));
        return;
    }

    const removeBtn = e.target.closest("[data-remove-key]");
    if (removeBtn) {
        removeFromCart(removeBtn.dataset.removeKey);
    }
});

// Modal close
els.modalClose.addEventListener("click", closeProductModal);
els.modal.addEventListener("click", (e) => {
    if (e.target === els.modal) closeProductModal();
});

// Cart drawer events
els.cartToggle.addEventListener("click", openCart);
els.cartClose.addEventListener("click", closeCart);
els.cartBackdrop.addEventListener("click", closeCart);

els.clearCartBtn.addEventListener("click", () => {
    if (!state.cart.length) return;
    state.cart = [];
    saveCart();
    renderCart();
    showToast("Cart cleared");
});

els.checkoutBtn.addEventListener("click", () => {
    if (!state.cart.length) {
        showToast("Your cart is empty.");
        return;
    }
    const total = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
    closeCart();
    showToast(`Demo checkout complete — ${formatPrice(total)} (no payment charged)`);
});

// Boot
loadProducts();
